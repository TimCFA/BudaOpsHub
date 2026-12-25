# BudaOpsHub

Ops web app for Chick-fil-A Buda (Flask + vanilla JS). Tests: `python3 -m unittest discover tests`. GitHub runs them on every pull request and on main (`.github/workflows/tests.yml`; Tim, Nov 23 2026), so a PR shows a green check or a red X before it's merged; don't merge on a red X.

## What the hub is for

The guiding philosophy (Tim, Dec 13 2026, from the outside design review's
insights he "really appreciated": "It's about creating an ethos or guiding
philosophy for the website. A way of understanding the core purpose of what
we're creating and the psychology we are trying to understand when creating
functionalities"). Judge every new page, card, line and button against it,
and say in the proposal which question it answers.

The hub is not a set of pages. It answers the question someone walked up
with. Nobody opens it to browse: they come mid-shift, one hand free, a few
seconds, with one of about six questions. What am I supposed to do right
now? Where am I assigned? What needs attention? Who needs help? What must I
finish before this shift ends? What is happening next? The categories are
how the hub stores things, never what a person has to think about
(task-oriented, not page-oriented).

- Attention is the scarce thing. Everything on a screen costs everyone who
  reads it, so each item earns its place or goes ("We have to be really
  intentional with what gets added to the homepage").
- Recognise, don't work it out. A person knows what they are looking at
  before reading a number, and never has to remember where something lives.
- The hub decides, so the person doesn't have to. It knows who they are,
  their role, the time of day and the device (a team member's iPhone, a
  leader placing people, a kitchen iPad at a glance are not the same
  screen), so it leads with the one thing that matters ("I really don't
  want to add decision fatigue").
- One job a screen. Home is your day, Needs you is what waits on you, Hub
  is the way to everything else; don't let one become all three.
- The same meaning everywhere. A colour, a card, a button and a way of
  asking mean one thing on every page, so people stop reading and act.
- A good leader, not an auditor. Clear about what needs someone, never
  "judicial and negative"; encouraging where someone just finished
  something.

The test for anything new: whose question does it answer, at what moment,
and what does it let us take away? My wording of Tim's intent until he
corrects it.

## Leadership resources

Books, podcasts and frameworks the leadership team draws on for style and ethos.
Factor these in when relevant to insight, feedback, or decisions on CFA Buda work.

Books
- Excellence Wins — Horst Schulze
- Good to Great — Jim Collins
- The 5 Dysfunctions of a Team — Patrick Lencioni
- The Four Disciplines of Execution (4DX) — Chris McChesney, Sean Covey, Jim Huling
- Unreasonable Hospitality — Will Guidara
- 2 Second Lean — Paul Akers
- The Heart of Leadership — Mark Miller
- Leaders Eat Last — Simon Sinek
- Atomic Habits — James Clear
- The Infinite Game — Simon Sinek
- The 8 Concepts of Bowen Family Systems

Podcasts
- Lead Every Day Podcast
- The Andy Stanley Leadership Podcast

The Leadership Playbook also uses: Win Every Day (Mark Miller), Working Genius
(Lencioni), Make Your Bed (Admiral McRaven).

## Quotes

Home screen quotes (`homeQuotes` in static/js/zone-reset.js) must be verbatim and
checked against a published source; each carries its author and source. Never
paraphrase or add an unsourced quote.

The quote is meant to stand out, not shrink (Tim, Dec 6 2026: "It looks
like clutter now because it doesn't stand out"; "the best quotes and the
best way of displaying them"): a pull quote on its own white card under the
greeting, a big red opening mark, the words in the slab at headline size
(bigger the shorter it is: `homeQuoteSize`), the author in small caps over
the source. One quote a day, the same on every device in the store
(`homeQuoteOfDay`; it was a new one at every load), a tap shows another
until the next load. No quote over 200 characters (`HOME_QUOTE_MAX`); ten
that were long or needed their context went that night. Tests: `TheQuote`
in `tests/test_right_now.py`. On a phone it is smaller since Dec 13 2026
(see Home on one screen): two lines at most on its card, who said it on one
line.

The list was audited on Dec 8 2026 (Tim: "Are they the most impactful? Are
they the most succinct and clear?"): 28 kept, 23 cut (lines that need their
story, near-duplicates, a wording that didn't match its book), 13 added from
the coaches the team studies (Coach K, Saban, Kobe, Wooden), each from a
primary source (Duke's own magazine and talks, Alabama's press-conference
transcript, Nike's Mamba Mentality pages, the books). A line anyone on the
team can act on beats one only a leader can. Popular lines with no original
found stay out (Saban's "this drill, on this play", Kobe's "Rest at the end").
Every quote carries `es`, the kitchen's Spanish, shown under the English only
while Home is on the kitchen's side (`is-boh` on the box, right-now.js) and
marked "Traducción": the English is the quote of record.

Encouraging lines (Tim, Dec 8 2026: "encouraging and inspirational language,
keeping it simple"): one short line where someone just finished something,
never on a screen used mid-rush and never the Home banner: a handoff's last
zone reset, a Food Safety walkthrough, a form sent, Feedback on Ops Hub, a
new hire's Day 1 and last day on the card, a waste streak of two days or
more, a trial item signed off Crushing it. The kitchen's carry Spanish.
Tests: `tests/test_encouraging_lines.py`.

## Spanish

Everything the kitchen (BOH) team sees carries Spanish next to the English; FOH
stays English-only to keep it uncluttered. New or changed text on those screens
(Set Ups and Waste on their BOH side, Food Safety, Prep Board) gets its Spanish
from the glossary in `static/js/spanish.js` (`esHtml` / `esLine`, `data-es` in
the page); `tests/test_spanish.py` fails if a phrase is missing. On FOH the
Spanish is hidden (`esSyncSides`, the `es-off-*` classes in theme-cfa.css).

## Theme

`static/css/theme-cfa.css` loads after `main.css` and carries the look: Chick-fil-A
red (#DD0031) for actions and limits, Chick-fil-A navy (#004F71) for dark "stats"
cards, a soft cool grey ground (`--cfa-bg:#F2F4F7`) under white cards (no tan or cream; Tim, Nov 23 2026: pure white was too bright), slab-serif headings and hero numbers (Zilla Slab) with a
grotesque body (Figtree); both fonts stand in for Caecilia and Apercu until the
brand fonts are licensed (swap `--font-display` / `--font-ui`). Line icons (inline
SVG), never emoji. New components go in the theme's conventions.

Design rules (Tim, Dec 13 2026, from the outside design review he said yes
to; `tests/test_design_rules.py`): two typefaces, always through their
tokens (`var(--font-display)`, `var(--font-ui)`; never a font's name in a
rule, a script or the page), and the page downloads those two from Google
Fonts and nothing else (Outfit, Inter, Fraunces, JetBrains Mono and DM Sans
went that night; numbers in a monospace use the system's). A token never
names itself. Colour by meaning only, from the tokens below. Corners: pills
and round buttons 999px, cards 12-14px, rows and fields inside a card 10px,
small chips 6-8px; the stylesheets still hold older values, so match the
nearest of these rather than adding a new one. Touch targets 44px.

A type and spacing scale (Tim, Dec 13 2026: "Yes" to A of the review's
unified design language; `tests/test_design_scale.py`): sizes are tokens by
their job at the top of theme-cfa.css (`--fs-label` 11, `--fs-meta` 12,
`--fs-small` 13, `--fs-body` 14, `--fs-row` 15, `--fs-lead` 16, headings
18 / 20 / 22 / 24, hero numbers 28 / 34 / 44) and spacing steps of 4
(`--sp-xs` 4, `--sp-sm` 8, `--sp-md` 12, `--sp-lg` 16, `--sp-xl` 24), with
the even pixels between allowed. The stylesheets held 95 font sizes when it
came in, so it is a ratchet: no stylesheet may hold more off-scale sizes or
spacings than it did (`BASELINE` in the test), a new stylesheet none; lower
a file's number when a rework brings it down. New rules use the tokens.

Motion (Tim, Dec 14 2026: "It's starting to feel a little choppy and
slow"; `tests/test_motion.py`): quick and only where it helps. A page
change is a 0.12 s fade, opacity only, on a touch screen; a computer opens
the page at once (Tim, Dec 15 2026: the fade read as a delay on each click); Home's and Zone Resets' rise and bar
fill are still within about half a second of the tap; a sheet slides in
under a quarter second. Animate `transform` and `opacity` only, never
layout or a shadow every frame (a pulse is a ring on `::after` that fades),
never `transition:all`, and every animation sits under
`prefers-reduced-motion:no-preference` or is switched off under `reduce`.
Saved data that comes in while a finger is on the glass or the page is
still scrolling waits until it is still (`stateMoving`, `stateWhenStill`
in storage.js) before the page redraws.

One way to confirm (Tim, Dec 13 2026: "Yes" to B; `static/js/confirm-sheet.js`,
`hubConfirm`, "One way to confirm" in theme-cfa.css, prefix `cf`): every
"Are you sure?" asks on the hub's own sheet, never the browser's
`confirm()` (36 went that night): the question in the slab, what happens
in a sentence, Cancel on the left and the action on the right named by its
own verb ("Delete", "Remove PIN", never "OK"), red with the focus on Cancel
when it can't be undone (`danger`), the kitchen's Spanish where the screen
is the kitchen's (`es`). `if(!(await hubConfirm({title, body, ok, danger})))
return;` in an async handler. A page's own in-row ask (Team and sign-in's
`tlAsk`, Points' removal that asks why) stays. Tests:
`tests/test_confirm_sheet.py`, which fails if a `confirm()` comes back.

Progress the one way (Tim, Dec 14 2026: "I don't like the thin lines that
we so frequently use through the site to measure progress or amounts"; of
four mock-ups he picked D, "By job"; project files, `progress-visuals/`):
a ring (`.hub-ring`, `--p` 0 to 100, the count or an icon in its middle)
says how much of one thing is done, a bold bar (`.hub-meter`, the number
inside, an optional goal mark) compares rows; both in "Progress: rings and
bold bars" in theme-cfa.css, written inline (no helper, so a page's logic
still runs alone in node). Tones are the status tokens; `.is-on-navy` on a
banner. Never a bar, track or meter under 12px again
(`tests/test_progress_visuals.py`; Scoreboards → Systems follows in #481).

"Not saved yet" (Tim, Dec 13 2026): an amber chip at the head of the header
while a change hasn't reached the server, a save that failed and waits to
try again or one out over eight seconds (`saveSignalSync` in storage.js,
fed by `saveState`, never a timer reading the whole state); a tap sends
again and says it goes by itself once the signal is back, and the phone
coming back online sends at once. Kitchen side carries "Sin guardar". It
covers the saved state (Set Ups, lists, waste, everything through
`/api/state`), not the event stores that keep their own outboxes.

Search from any screen (Tim, Dec 13 2026: "Yes if it doesn't add much
clutter"): one round search button in the header, and "/" on a computer,
open Hub with its Find box ready (`hubOpenSearch` in bottom-nav.js). One
search, Hub's; it matches every word typed in any order, accents ignored,
across a page's name, Spanish, `about` and `find` words, so a common way of
saying it ("time punch", "my schedule") goes in `find`.

Needs you (Tim, Dec 13 2026: "5. Yes", then "Build it as mocked up";
`static/js/needs-you.js`, prefix `ny`, "Needs you" in theme-cfa.css): one
list of what waits on the person holding the phone, `/needs-you`. Nothing
new on Home: the way in is a pill at Hub's foot while something waits
(`nyHubFoot`, red when something is red; Tim, Dec 19 2026: "let's get rid
of the needs you card at the top") and its count on the bar's Hub tab
(`needCount` in bottom-nav.js). No new data: Home's own card
(`rnCardFor`: a red or amber banner, lines with an `RN_NEEDS` tone, a
leader's zones with nobody, the orderers' hospitality order), the Admin
Team's Forms inbox count (`hlFormsWaiting`), Admin's counts
(`hubAdminCounts`: Points' To do) and schedule requests for those who
answer them. Right now (red) then Waiting on you; a tap goes where Home's
line goes (`rnGo`). A shared store device has no list. Tests:
`tests/test_needs_you.py`.

## Tab bar and header

The computer's sidebar (Tim, Dec 15 2026: the tab row and its drop-downs
felt "very old and archaic"; of three mock-ups he picked A, the sidebar;
project files, `computer-nav/`): on a computer the tab row is gone from
sight and a sidebar sits on the left, open the whole time (`side()` in
bottom-nav.js, `static/css/side-nav.css`, prefix `snav`). Find a page (Hub's
one search, "/"), then Home, Needs you (only while something waits, with
its count), Set Ups, Lists (its name opens the last list, as the bar does;
the arrow opens its pages), Waste; then four of the person's go-tos; then
the other categories from `CATS`, each opening in place, the one holding
the page on screen open and the ones opened kept on the device
(`cfaBudaSideOpen`); Scoreboards is a line a board; Manage and Feedback at
the foot. The title moved into it, so the header holds the badge, the
waste chip and dark mode. The header alone is the band there, so it melts
into the page as a touch screen's does (Dec 15 2026: it ended in a hard line). Under 1100px it folds to a rail of icons, the
go-tos left out, and a category's pages open beside it on hover or focus.
Set Ups and the Schedule Builder, which take the screen's whole width
from 1160px, take the width beside it (Dec 15 2026: they slid under it),
and Needs you is never also a go-to. It is drawn by the same `can()` as Hub and the bar. Counts, Right now and
you (Tim, Dec 19 2026: of three ideas from other apps' sidebars he took
A, "but let's move needs you to the bottom of its section"; project files,
`sidebar-ideas/`): Needs you is the last of Home, Set Ups, Lists, Waste;
a row's count says how it stands (solid red waits on you, washed red is
Set Ups' open spots now, quiet grey a plain count such as Lists' "4 of 9"
zones at the handoff that's up); for a leader on the floor (Team Leads,
directors, the manager PIN, never the Admin Team) while the store is open
a Right now card (the daypart, its Lead Captain, Front and Kitchen on,
open spots, the next or late timer; a tap opens Set Ups) sits above who's
signed in (initials, name, role, View as) in a dock kept in sight at the
foot (`sideFloor`, `sideNowCard`, `sideMe`); the card is off on Home,
which says the same. Read from Home's own helpers in right-now.js, nothing
new asked of the server. The person stands in for the header's badge and
View as on a computer; the rail has no dock and keeps them in the header.
A touch screen
(hover:none and pointer:coarse) never gets it: the bar stays. The old tab
row stays in the page, hidden, for the code that presses its tabs
(`launchShowTab`). English only (leaders' computers). Tests:
`tests/test_side_nav.py`.

On a touch screen (phones and every tablet) the tabs are a bar at the bottom
(`static/js/bottom-nav.js`, "Bottom tab bar" in theme-cfa.css; Tim, Nov 12
2026), the same for everyone (Tim, Dec 8 2026: "I do think we want the
bottom bar to be the same for all levels"; on Dec 9 he picked Home, Set
Ups, Lists, Waste, Hub: `BAR`, `barFor`). Only a signed-out phone with
sign-in required differs (Home, Our Why, Guides). Lists opens the list last
used on that device (`cfaBudaLastList`, `lastList`); a kitchen iPad that
never opened one starts on its Prep Board.

The bar's look (Tim, Dec 15 2026: "is there anything we can do to improve
the ui"; he picked A2 of the mock-ups, project files `bottom-bar/ideas/`):
one frosted capsule floating a little above the iPhone's home line
(`--bnav-gap`, `--bnav-tile`, `--bnav-h` follows), every tab named, the
open tab one ink tile (the sidebar's "selected", never red) that slides
to the tab tapped (`.bnav-pill`, `placePill`), a press shade. Spanish
under the names only where the screen is the kitchen's (`html.bnav-has-es`
from `rnOpeningSide`: a kitchen iPad, or someone on the kitchen's floor
alone today), Set Ups as "Posiciones" there (`barEs`; the rest of the hub
still says Configuración until the kitchen team confirms). The bar hides
while the keyboard is up (`kb-open`), and a tab tapped is back where it
was left on it this visit (`scrolledTo`); a tap on the open tab goes to
its top. Never put a class the bar's CSS names (`bnav-es`) on `<html>`:
it hid the whole page once. Tests: FloatingBar in `tests/test_bottom_nav.py`.

One way around (Tim, Dec 8 2026: "unify the navigation and accessibility of
items"; "Scoreboards should all be moved and housed only in a scoreboards
category"): every page is in one of eight categories with one name everywhere
(`CATS` in bottom-nav.js: Lists, Scoreboards, Leaderboards, Talent, Plan,
Requests, Culture, Admin; Leaderboards since Dec 11 2026, Admin since Dec 12), or is one of the bar's own (`HUB_FOOT`). Plan and Requests were
one, "Plan and order", until Tim split them (Dec 9 2026: "Plan could house
set ups, schedule, calendar, schedule builder ... Order houses all of the
forms, maybe we combine task delegation on this one"; he took "Requests"):
Plan is the Schedule, Schedule Builder, Calendar, Forecast and Roles;
Requests is Forms, Hospitality Supplies and Tasks (still switched off). Set
Ups stays on the bar. A category's name lives in `CATS` only; the
computer's menu label is drawn from it. Hub shows the seven as its
groups; the computer's tab row is Home, Set Ups, Lists, Waste, then the
Scoreboards, Talent, Plan, Requests and Culture menus, then Manage, the same
row for everyone: each menu is filled from `CATS` through `can()`
(`menus()`), and a menu with nothing the person can open hides (that row
is hidden since Dec 15 2026; the sidebar above shows the same). Launch mode
no longer changes how anyone gets around, only what `can()` lets them open.
Every scoreboard is a tab of the Scoreboards page (`/scoreboards`; the old
`/scoreboard` still opens it, `OLD_PAGE_PATHS` / `PL_OLD_PATHS`): This week,
Quarter, Waste, Guest, Zones (`BOARDS`; the first, second and fourth are the
full site's), each its own line in the computer's menu and its own address
(`/scoreboards#zones`). The Waste page and Zone Resets each keep one line
to their board (`.waste-sb-link`, `.zr-lb-link`), never a pill row. A new
page goes in a category in `CATS` (tests/test_one_way_around.py). Hub (`/hub`, "Hub" in theme-cfa.css) is a page, not a
sheet. Reorganized Dec 8 2026 (Tim: "it still feels a little difficult to
navigate"; the mock-up was "Better"): "Find a page" on top (beside the title
from 640px); Your go-tos, big icons (8 for leaders, 4 for the team), the pages
this person opens most on this device (`cfaBudaVisits`, a visit counts half
after two weeks, twice at least), topped up from their role's list (`GOTOS`;
`GOTOS_LEARN` false keeps the role's list: still Tim's call); then every
other page in the seven categories (`CATS`), each one white card of rows, three
columns from 900px (`hubColumns`, each group to the shortest) and one on a
phone in the groups' order; since Dec 19 2026 (Tim: "I find it hard to locate what i need on the hub
page"; he picked A of the mock-ups, project files `hub-scan/`) a page is one line, its icon and
name (what it is for only on search results, the Spanish only on the kitchen's side), the groups in
one fixed order in four columns from 900px (`HUB_COLS`) and two across on a phone; Needs you, Feedback and Dark mode in a small row at
the foot; Manage is the first go-to for whoever opens it (Tim, Dec 19
2026: "I personally need manage higher on the page"). A page added later lands in a group by its `PAGES` group
(`HUB_OF`). Manage keeps its own four groups. A
page shows there only to those who can open it, by the same rules
activateView keeps (`can()` in bottom-nav.js; keep the two in step). Every page
has one name everywhere (`PAGES` in bottom-nav.js; the computer's Lists menu
says the same). Every page also has one line on what it is for (`about` in
`PAGES`; Tim, Dec 6 2026, from Levelset's menu): under its name in Hub, on
Talent and in the computer's menus, and Hub's search finds it; a new page
needs one (tests/test_bottom_nav.py). Hub's pages are full-width rows on a
phone, two across from 640px. A computer kept the tab row at the top (the
sidebar since Dec 15 2026), each
tab as wide as its words and never narrower (`min-width:max-content`; Dec 12
2026, equal shares ran Scoreboards, Leaderboards and Talent together). It
goes by touch (`hover:none` and `pointer:coarse`), not width, so a counter
tablet on its side still gets the bar. The bar opens pages the one way the
rest of the hub does (`launchShowTab`), so it and the top row never disagree. The bar stays clear of the browser's own
bottom toolbar (Tim, Dec 2 2026: Chrome for iPhone's covered it on scroll):
the viewport tag carries `viewport-fit=cover` so the safe-area insets are
real, and `--vv-gap` (kbSync in state-and-utils.js) lifts it by whatever the
visual viewport leaves hidden below; keep both. Neither reached Chrome for
iPhone, whose toolbar floats over the page and tells it nothing (Dec 3 2026,
Tim's phone after #356). Five rounds of guessing when it was there (#357 to
#361) left the bar covered or a white strip, so Tim picked "Home screen app"
(Dec 3 2026): the hub no longer guesses about any browser, and a one-time
card on an iPhone browser says how to add Ops Hub to the Home Screen
(`static/js/install-tip.js`, "Add to Home Screen tip" in theme-cfa.css; Got
it hides it for good on that phone; never in the app itself). Opened from
there it runs full screen (manifest.json, display standalone) with no browser
bars and no rubber-band bounce (`overscroll-behavior-y:none` on `is-standalone`; Tim, Dec 3 2026: a pull at the top dragged the bar up the screen), and the header's reload button stands in for pull-to-reload. Don't
bring back browser-specific room for the bar. `?bardebug` on the address shows
what the page can see of the browser's bars. Anything else pinned to the
bottom of the screen sits above it with `var(--bnav-h)`; on Tasks the Pass's
own views go back to a row at the top, so there is never a second bar. The
header has no clock and is one row where it fits; on a phone the badge and
the waste chip, which keeps its own look (Tim, Nov 12 2026), sit on a second
row.

One meaning a colour (the Nov 2026 refresh): ink is "selected", red is "now"
and "needs someone", navy is stats, green is done. On Set Ups the open
daypart is one white card with its positions as rows inside, and a red ring round the whole card; a spot's zone
colour is on its number badge. Zone Resets has its own page since Nov 23 2026 (see Zone Resets). The Waste logger keeps
its own look (Tim's call); Home got its own redesign on Nov 21 2026 (see
Home), on the same colour meanings. Tests: `tests/test_bottom_nav.py`.

## Manage

Manage speaks the Hub's language (Tim, Nov 24 2026: "ensure the manage tab
accommodates the new layout"; manage-and-import.js, "Manage in the Hub's
language" in theme-cfa.css): its twelve sections are rows under the Hub's
four groups (Run the shift, People, Numbers, Admin), each named as its page
is named everywhere (`PAGES`); Team list, Levelset, Guest Obsession, TX and
LX, Uploads, Settings and Health are Manage's own. On a phone the list is the
first screen and a tap opens one section (`/manage#waste`, a step back
undoes); from 960px the list stays on the left, the open row in ink. The
Uploads row says how many reports wait today. Admin is the first group on
Manage (Tim, Dec 3 2026: "put the admin section at the top"); the others
keep the Hub's order. Uploads opens with its one drop box, which knows the
store's clock-in PIN report (`looks_like_pin_report` in reports_parser.py,
a "Name, PIN, Role" CSV in data-uploads.js) and hands it to the Clock-in PIN
report card under it (`acTakePinFile`, accounts.js), the owner's only as
before. A file the hub never reads (Word, Numbers, HEIC...) is named for
what it is (`duNotAReport`).
A sheet of birthdays or hire dates (`duLooksLikeTeamDates`) opens in Profiles'
own import (Team → Import birthdays and hire dates; `hcReadSheet`), for
directors and the Admin Team only, which shows every change before it saves
(Tim, Dec 3 2026). A birthday with no year, or one too recent to be right
(Excel makes "5/4" this year's), is named on that check, never saved
(permit_sheet.py). From the audit Tim approved (Dec 3 2026: "go
with your instincts"): every report in Uploads is one line until tapped
open (`duMiniHtml`; one waiting on a choice stays open), and Today's card
no longer lists them again; Team and sign-in (the `directors` section)
holds the team list, the Google directors (Accounts) and Require sign-in;
the full backup sits under Health and backup; Settings is launch mode and
this device; the new hire's lines are "New hire Home card" under People;
Levelset shows one "No PEA ratings yet" card until there are ratings
(`.pea-needs-data`); Guest Obsession shows what the uploads filled as tiles
and folds the form behind "Edit the figures" (open when nothing is
uploaded); each card's intro is `.mg-intro`. Tests:
`tests/test_manage_uploads.py`. A breadcrumb in the hub's text
("Manage → Levelset") uses these names. Tests: `tests/test_manage_layout.py`.

## Team and sign-in

Manage → Team and sign-in in the hub's language (Tim, Dec 8 2026: "Updating
the UI on the team member level and sign in"; "some team members still
listed who aren't on the team anymore"; team-list.js, "Team list" in
theme-cfa.css): everyone as a row with initials, under their role's name
on Everyone, the role on the right, never a drop down. A tap opens the row
in place: the role as buttons, a Team Lead's focus, Open profile, Left the
team (Profiles → Team's own departure log, name filled in: the one way a
leaver comes off the PIN list), and for a director or a leader-list row
Take off. A role change and a take-off ask once in the row (`tlAsk`) before
anything saves; no `confirm()`. "Worth a look" lists who may have left
(`tlQuiet`: a Team Member, Trainer or Team Lead with no shift on the rosters
in 14 days, only while the rosters hold recent days), who gave notice
(`tlLeaving`) and leader-list names with no PIN; it only marks, never
removes. Require sign-in is a switch that says On / Off, store devices are
rows with Remove in words, and the sign-in sheet says "Sign in" until
someone is. Tests: TheLook in `tests/test_team_list.py`.

Off-site (Tim, Dec 18 2026: "we should probably have a label for
people that are not in restaurants", like Katherine Gomez, the marketing
consultant on payroll; the Admin Team keeps its own role; he picked the
shorter "Off-site" over "Not in restaurant" the same night, and since it is
"exceptionally rare", "still a functionality but not really a pronounced
one", never part of onboarding): a quiet "Mark off-site" link at the foot of
an open Team Member, Trainer or Team Lead row on Team and sign-in, beside
Done ("Back in the restaurant" on an off-site row; `.tl-quiet`), asked once
on `hubConfirm`. The mark is
kept apart from the PIN list under `secure/notInRestaurant` (app.py
`OUTSIDE_PATH`, `/api/team/outside`, `_outside_keys`, read with the auth
lists), so a PIN report never wipes it. They keep their PIN and sign-in;
`/api/team/names`, `_pass_people` (Profiles, Tenure, Celebrate, Points,
PEAs, View as), the headcount and turnover counts and Onboarding leave them
out; Team and sign-in lists them last under their own heading. Directors,
the manager PIN and the Admin Team set it. Tests:
`tests/test_not_in_restaurant.py`. On Onboarding each person waiting also
has "Not a new hire" (`onboarding.not_new`: set up, not in training, no hire
date guessed).

Add a team member (Tim, Dec 9 2026: "Is there an easy way to add individual
team members when they're hired for easy onboarding? Or do i have to just
upload a new pin list"): Profiles → Team's "Add and bring in" card, and a
row under the list on Team and sign-in that opens it (`hcAddHtml` /
`hcSaveAdd` in headcount.js, `tlAddMember`; app.py `/api/team/add`): name,
clock-in PIN, role as buttons, hire date (today to start), birthday if
known, one save. The PIN goes on the list as Set PIN puts one
(`_put_team_pin`), so they sign in at once and count as joined; the dates
go on their profile, so Profiles, New Hires and Tenure have them that day.
Names on the schedule with no PIN are a tap away on the form. Directors,
the manager PIN and the Admin Team (`_turnover_access`; the build's pick,
Tim may change it). Front or kitchen is not asked: it comes from the
schedule. The next PIN report finds them by PIN; a report that spells them
another way moves their profile to its spelling (`_profiles_follow_pins`).
"No PIN for them? Save a profile only" is the old profile-only add. It is
also how a director is added (Tim, Dec 11 2026: "remove the add a director
function, let's just have add team member"): Director is the last role, the
PIN optional (it goes on the PIN list as a Team Member's, and the Directors
list, which the page saves, makes it sign in as a director); Team and
sign-in has no Add a director of its own, and the Google accounts card's
button says Add Google account. Tests: `tests/test_team_add.py`.

## Profiles

A person's profile is the deep dive the support team needs to run the
restaurant from off site (Tim, Dec 18 2026), never today's floor: no
"Today" spot or shift on its banner and no week of shifts on it (Set Ups
and the Schedule have those). Its tabs say what is in them: Overview,
PEAs and training (PEA by position, My PEAs, a trial, the first 60 days,
badges), and for directors and the Admin Team HR file (attendance,
employment details, level, points, PTO, notes). Badges are not an At a
glance tile, only their card on PEAs & training (a point of pride, not an
admin fact). At a glance (Tim, Dec 18 2026) is the admin facts: Position
(which says certified or not), time with us and the hire date, the food
handler permit (own profile, directors and the Admin Team) and time and
attendance points this quarter (`pfPointsTile`: your own from
`/api/me/points`, anyone's for directors and the Admin Team; it replaced
leaders' Off the roster count, Tim the same day); the Next level steps head PEAs & training, naming
the PEAs still to get there (`pfPeaToGo`). The keys stay `growth` and
`record` (`pfOpenMine('growth')`). Tests: `tests/test_profiles.py`.

Pay rate (Tim, Dec 19 2026: "just directors and up for now until we
finalize who is at what pay rate. I don't want them to see an inaccurate
number"): the first card on the HR file (`static/js/pay-rate.js`, prefix
`pay`, `static/css/pay-rate.css`; app.py `/api/team/pay`): the rate in
force, one dated ahead as Next, and every change with its start date, a
reason (`PAY_REASONS`; Other needs a note) and who entered it; Remove is
for a mistake. A director signed in or the owner reads and enters it
(`_pay_access`, `payShown`); never the Admin Team, the shared manager PIN,
the person or under View as. Kept under `secure/payRates`, never in
`teamProfiles` (the Admin Team reads that) or a saved-state section.
Tests: `tests/test_pay_rate.py`.

The pay scale (Tim, Dec 23 2026: "so we can have those automatically input
instead of manually inputting all those"; of three mock-ups he picked A,
"Fill everyone once, then suggest"; project files, `pay-scale/`): Admin →
Pay Scale (`/admin/pay-scale`; `pay_scale.py` the rules, app.py
`/api/team/pay-scale`, `static/js/pay-scale.js`, prefix `psl`,
`static/css/pay-scale.css`), Pay rate's own people only (`_pay_access`,
`payShown`). The scale is a starting and a certified wage for nine lines
(`LINES`), kept with the pay periods under `secure/payScale`; the store's
figures never go in the repository, a test or a screenshot. The page lists
who has no rate, or whose level or line on the scale moved, each worked out
from their role, level and side; open or limited availability is offered
from the rosters (`on_rosters`: three full weekday shifts in a week is open,
none is limited) and asked when it isn't plain. Nothing saves until a
director presses Save, all in one write, and someone paid off the scale on
purpose is left alone. After that the HR file offers the new rate when a
level changes. The Admin Team is not on the scale.
Two dates (Tim, the same night: "track one when they officially pass their
evaluation and are cleared for next steps, and then secondarily when their
pay rate will or did take effect"): the day they passed is kept once, on
their Certification Review (`clearedOn`, read through
`forms_api.cleared_on`); the pay entry keeps the review's id and its own
`effective`, offered as the first day of the next pay period
(`next_period`; two weeks, Sunday to Saturday, from the pay stubs Tim sent:
`PAY_PERIODS`, until a director saves another on the page). One passed outside the hub is typed on the entry
(`passed`). Both show on the HR file and under "Certified: passed and paid";
the Admin Team's ticket shows the two days, never the rate. Tests:
`tests/test_pay_scale.py`.

## Onboarding a new team member

One mark, set once, that every page reads (Tim, Dec 17 2026: "address the
disunity between profiles, new hires, pin reports ... if we add a pin
report, there should be some kind of addressing of a variance of new people
on the pin list, and then some way to assign them in training"; he picked
"Build it as proposed"; doc and mock-ups in project files, `onboarding/`).
`onboarding.py` (pure), app.py `/api/team/onboarding` and `_training_now`,
`static/js/onboarding.js` (prefix `ob`), `static/css/onboarding.css`.

The mark is on the person's Profiles record (`secure/teamProfiles`):
`scheduleName` (the name the schedule has for them when it isn't the PIN
list's: "Sam Ortiz" for "Samuel Ortiz"), `hireDate`, `training` (on or
off: a rehire or a transfer), `trainingDone` (a date, from "Done training"
on their New Hires card) and `onboarded` {by, at}. Profiles' own save keeps
those four (`team_profiles`). Who waits: someone new on the PIN list (the
turnover log's `hires`, so never the first report) in the last 45 days
(`WAITING_DAYS`), still on it, a Team Member, Trainer or Team Lead, whose
profile has no hire date and was never set up. They are set up on their
own page, Admin → Onboarding (`/admin/onboarding`; Tim, the same day: "it'd
be nice if Onboarding was a standalone tab filed under admin ... theres a
lot that will go into properly onboarding someone", so the onboarding
checklist and what comes after go on this page): who waits, a block a
person (a row across from 760px) and one save, then the ways in (Add a team
member, the PIN report, New Hires). They also wait as one row on Needs you
(`obNeedsYou`), and right after a PIN report is saved a card under it says
"New on the PIN list" (`obAfterPins`); both open the page; never Home. Each
one is set up with: the schedule's name (an exact match, else up to four loose
ones, `onboarding.matches`; a name already someone else's isn't offered),
the hire date (offered: the day the report first had them) and In training
(on for a Team Member, off for the rest, `DEFAULT_TRAINING`). Add a team
member sets someone up the same way, with its own In training switch.
Directors, the manager PIN, the Admin Team and Talent Leaders
(`_talent_access`), never under View as. English only. The PIN report
still puts nobody on New Hires by itself, and nothing guesses a hire date.

The checklist (Tim, Dec 21 2026: "confirm availability, uniform sizes,
uniform was given to the team member, ensuring all apps are downloaded
(Hotschedules, pathway, Buda Ops Hub, Connectteams), first week schedule
assigned already, all paperwork is acquired (I-9 form, copy of government
issued I.D. from the front and back, social security number that will not
be stored on the website, food handlers license)"): "Getting them ready" on
Admin → Onboarding, a card a person (a `.hub-ring` of steps done) for
everyone on the PIN list as a Team Member, Trainer or Team Lead hired or
set up in the last 30 days (`CHECK_DAYS`; a hire date ahead counts),
never off-site or "Not a new hire"; a finished one folds under "All done"
for 14 days. Steps are `CHECKLIST` in onboarding.py, Tim's words; apps and
paperwork tick part by part. Ticks only: no file, no number. The only text
kept is the uniform sizes (60 characters, refused if it holds a run of
seven digits or more, so a Social Security number can never be typed in).
One record a person under `secure/onboardingChecklist/<profile key>`
(app.py `CHECKLIST_PATH`), never a saved-state section; POST
`/api/team/onboarding` with `tick` or `sizes`. Directors, the manager PIN
and the Admin Team (`_turnover_access`); a Talent Leader sees no checklist
(paperwork is outside their area). Tim, Dec 23 2026: "stick with ticks
for now because I don't want sensitive info on the site". The last step is
"Career goals asked" (Tim's Dec 3 action item; Dec 23: "Yeah we can add
that"): done by itself once they have written their career goals on their
profile (`secure/teamGoals`, app.py `_goals_written`, only that they have,
never the words), or ticked by the leader who asked them. Tests: Checklist
and ChecklistEndpoint in `tests/test_onboarding.py`.

Every page reads one answer (`_training_now`, kept two minutes, dropped on
a profile save): New Hires' own report, Day 1 their first shift, the first
60 days, the roster's In training tag counting too unless the mark says
not. Set Ups' "New · Day N" tag (60 days since then; it was 30 from the hire
date) with a short first name found the hub's one way (`nhInList`) and
`off` honoured over the roster's tag; the leaders' "New hires on today"
line; a new hire's own Home card (`apMine.training` from `/api/me/extras`:
their day, or `off`; RN_NEW_DAYS 60); the huddle's who is new; a trainer's
who they train. Tests: `tests/test_onboarding.py`.

## Turnover over time

Profiles → Team, under Rotated off (Tim, Dec 9 2026: "a way to analyze not
just the most recent turnover and retention stats"; he picked the hub's own
record, by month, from the mock-up; `static/js/turnover-trend.js`, prefix
`tt`, `static/css/turnover-trend.css`): the last 12 months' turnover (who
left over the average team, since the first PIN report until there are 12
months; against the 12 before once 24 are kept), quit and let go, the share
of hires still here at day 90; left and joined as bars by month (12 months or
All kept); a row a month with its %, a tap lists who left and joined; still
here at 90 days by hire month (counted once all are past day 90); why they
left and how many could be rehired (it replaced "Why they leave"). Read only
from what `/api/team/headcount` already sends directors and the Admin Team
(counts, departures, hires): nothing new is kept or uploaded. A departure
still to come or marked a false alarm doesn't count; one waiting to be
explained does. No Analytics Hub turnover report is read. English only.
Tests: `tests/test_turnover_trend.py` (runs the page's logic in node).

## Page links

Every page has its own address (Tim, Nov 23 2026): `/setups`,
`/lists/timers`, `/tasks` and so on (`PL_PATHS` in `static/js/page-links.js`;
app.py `PAGE_PATHS` answers each with the same page; `tests/test_page_links.py`
keeps the two lists the same, and every view needs one). The hub is still one
page and loads nothing more for it: the address follows `activateView`. A tap
adds a step back can undo (pushState); a page the hub opens by itself (a
redirect, a redraw, a sign-in moving someone on) replaces the address, so
back never lands somewhere the person didn't choose. An address opens its
page once every script has run; one that needs a sign-in (Directors, Huddle,
Know the Numbers) opens once the sign-in is known, unless the person has
moved on; so does one the simplified site hides until a manager session is
known (`held` in page-links.js; Dec 4 2026: /experience/tx opened Set Ups
for a director). Every file the page loads is referenced from the root (`/static/…`,
`${API_BASE}/api/…`) so it works at any address; keep it that way.

## Home

Home is one glance at your own day (Tim, Nov 18 2026): the greeting and the
quote (culture first, always), then the Right Now card
(`static/js/right-now.js`), which changes by who is signed in; every line
taps through to where it lives, the item itself and not the top of its
page (Tim, Nov 23 2026): a break line opens Set Ups at the roster on Breaks
left (`rnOpenBreaks`; tests/test_home_links.py). Vision, Mission and Values and the Monthly
Leadership Wins are off Home (still kept in Manage as `homeData`, for a page
of their own later). Someone in their first 60 days (the roster's "In
training" tag from HotSchedules, or the one training answer: see
Onboarding a new team member) gets a new hire's card: their day number, who is on their spot with them, who to find
when they walk in, positions so far, and "Before your shift" lines a director
types in Manage → Home Page (Tim, Nov 20 2026; the training plan comes
later). The day's calendar events are quiet lines after the person's own
("Now" in red while one runs), and a new hire's card has none. The
Front / Back switch on the signed-out card is the device's (a kitchen iPad):
it sets which side Set Ups and Waste open on only while nobody is signed in
by name; someone signed in opens on Front, or the kitchen if that's the only
floor they're scheduled on today (`rnOpeningSide`; Tim, Dec 1 2026).

The look (Tim, Nov 21 2026: "more dynamic and engaging"; "The look" in
right-now.js and "Home: Right Now" in theme-cfa.css): the greeting carries
the person's name and sits on the page's own ground, so the first block of
colour is the banner. The banner is the First thing: a small label, the words
that matter in big type, the detail (red when it needs someone, green when
all is covered or done, navy for where you are). Under it a compartment per
kind of information: Your day as lines, the floor's counts as big-number
tiles, tickets as stubs, the calendar, then "More about today" and the way to
sign in as the page's one button. Every line is a small label over the words
that matter; a count out of a total draws a bar; a person's line leads with
their initials. Two columns from 860px. The card rises in when Home opens or
someone signs in, only for people who haven't asked their device for less
motion. What each role sees, and Tim's calls behind it, are in the comments
at the top of right-now.js and in `tests/test_right_now.py`; ask before
undoing one. Home is drawn in the first seconds of a load
(`tests/test_first_load.py`), so anything new waits for the late scripts or
is measured first.

Every box says what it is before its number (Tim, Dec 12 2026: "I have to
start reading the numbers to get context as to what im looking at"; he
picked the mock-up): a box opens with its icon and name ("Front", "Zone
resets"), then the number with a word after it ("16 on", "0 of 9 done"),
then where it stands in words on a tag ("2 open spots", "All spots
filled") with that colour on its edge (`rnBoxOf`, `rnBoxHtml`, "Boxes that
say what they are" in theme-cfa.css). A leader's boxes sit under plain
headings on the page's ground (`RN_BOX_GROUPS`: The floor, Our people, To
order); Front's and the Kitchen's breaks left share one box, each half its
own tap; no lead measures box while the banner is the Scoreboard's; the
banner's label is a tag. A new kind of count gets its name and words in
`rnBoxOf`; one it doesn't know still shows its own words over its count.
Only the look: rows, taps and Edit Home are as they were. Tests: TheLook in
`tests/test_right_now.py`.
Leaders on (Tim, Dec 14 2026: "Leaders names trailing off"): every leader
on rides on the row as `people`, so the box shows four circles at most
(three and "+N" past four) and every name under them, wrapping to two
lines on a phone, never cut at the box's edge.

What each tier sees was gone through line by line (Tim, Dec 6 2026: "I'd
like to be really intentional with the home page"; he answered a list of 21,
kept in project memory, `home-tiers`). What the phone can't work out comes
from one read, `/api/home/lines` (`home_lines.py`, drawn by
`static/js/home-lines.js`, a late script; at most every ten minutes a
person, nothing stored; under View as it is asked for as that person, see
View as). Everyone by name: what is
being celebrated about them today (birthday, work anniversary, a shout-out
of the last three days) comes first, and a day off says "Enjoy your day
off" with their next shift (`rnDayOff`; only when a next shift is on the
schedule). Team Members and Trainers: "Your PEA" is every
position they're rated on as a small chip, best first, its score and a dot
for its tier (green Crushing It, yellow On the Rise, red Not Yet; Tim's
pick), and a tap on one opens
that position's card and Training Guide; "All scores" opens their profile
(`rnPeaRow`, `rnPeaChipsHtml`, `peaguide:`; Tim, Dec 11 2026: "mainly
communicate all their PEA scores like how we had previously" without the
grid's room; it was one line of the best position from Dec 6). A new
hire: today's position opens its Training Guide, and this week's position
on their plan. A Trainer: who they're training today, "Today's PEA" for each
(never "owed": Tim found it "judicial and negative"), their PEA completion
(Tim, Dec 7 2026: "a blurb about their PEA completion rate"; `rate`,
`home_lines.pea_rate`: of the finished shifts of the last 30 days Set Ups
paired them with a new hire, how many had that new hire's PEA that day,
the count New Hires' PEA days sheet shows beside each trainer; never red,
green at every one, no line with no such shifts) and their own PEAs
given this month; the store's PEAs-a-day line stays the leaders'. A Team
Lead: a "Your day" section with their shift (no time left: "people don't
necessarily need to see time left on their homepage"), the dayparts they are
Lead Captain for and their huddle (when the pre-huddle opens, then to close
it), and the day's schedule as a quiet line. A director: huddles set and
closed today, and the Scoreboard (lead measures on track this week, the
year's sales against the goal). The Admin Team has its own Home (their
sign-in is a manager session, so it used to be the director's): clerical
and administrative only, nothing about who is on the clock or arriving
(Tim, Dec 6 2026: "Admin team is never in restaurant so their need for
operational knowledge is fairly minimal"). The banner is the Forms inbox
(counted at most every half hour: it reads every submission), then the
hospitality order, uniform credit to review and celebrations coming up; no
floor tiles, no roster line. A signed-out front counter: the zone handoff as a count
(never red), the timers, who's leading the shift. Off Home: "Uniform credit
left" and "Waste today". Not built: late-break tracking (the store isn't
scheduling breaks in the hub), an executive or operator tier (with the
second store), directors setting each role's default Home (its own change).
Tests: `tests/test_home_lines.py`.

The banner is the one most important thing for whoever holds the device,
in the same look on every tier (Tim, Dec 8 2026: one empty Breader spot was
"fairly insignificant" for the top of a director's Home; "i want every tier
to match aesthetic, having a similar banner that has the most important
piece of information to that team member present"; he approved the
mock-up). Each shows the first of its list that is true. A director: no
leader on a side's floor, a side `RN_SHORT_FLOOR` (3) or more spots short
now, a daypart running with no pre-huddle (its first hour only,
`HL_HUDDLE_LATE_MIN`; a director's own banner pick goes over it, `soft`:
Tim, Dec 11 2026, his pick never showed past Dinner's missed one at 9:35
PM), then the Scoreboard's lead
measure furthest behind this week with the $12M goal under it (navy), or
"Winning this week" (green) (`rnDirectorHead`, `hlScoreHead`); one or two
open spots stay on the Staffed tile. A Team Lead: their own pre-huddle once
it opens and isn't written, then the floor as before. A Trainer on the
clock: who they're training now. A new hire on their spot: their day and a
tap to that position's guide. Before a shift or on a day off: their
birthday or work anniversary. The Admin Team: a late hospitality order,
then the Forms inbox. The front counter: a late timer, the next timer, then
the zone handoff (never red); the kitchen iPad: prep still to make, the
Food Safety walkthrough, all prep made. A break and one's own zone stay
first for the team. A line the banner says leaves the rows (`drop`;
`rnBannerFor`). Tests: the Banner tests in `tests/test_home_lines.py`.

Home on one screen (Tim, Dec 13 2026: "I would love for the initial
screen, without having to scroll down, to contain all relevant
information"; of four mock-ups he picked A, "Tightened": every piece kept,
only smaller; mock-ups in project files, `home-one-screen/`). Phones only
(up to 600px; the header up to 520px), CSS only ("Home on one screen" at
the foot of theme-cfa.css): the header is one row (View as is its eye, and while viewing its arrow alone: the navy bar already says Back to me, and the words ran over the title, Tim, Dec 13 2026; the title is cut at its own edge and "Buda" is off, the
badge the person's initials, `ib-ini` in `renderInitialsBadge`, the waste
chip its amount and tube without "of $100"), the greeting one line with the
day where the logo was, the quote a two-line card, the kicker over the
banner gone (the kitchen iPad's switch stays), a slimmer banner without its
bar, small-caps group headings, shorter boxes (Breaks left's Front and
Kitchen side by side; who's next waits for the tap; a box with a tag hides
its detail line; a box alone on its row reads across). On Tim's iPhone
size a director's Monday-lunch Home fits above the bar; a small iPhone (SE)
still scrolls for the last rows.
A tablet too (Tim, Dec 19 2026: "on a tablet i would love for more
information to fit on one screen without having to scroll"; of three
mock-ups he picked B, "so everything fits symmetrically and cleanly";
project files, `tablet-home/`): a touch screen from 860px (an iPad on its
side) has a slimmer header, the greeting on one line with the day at its
right (no logo, no kicker; the kitchen iPad's switch stays), the quote and
the banner side by side at one height, and the day under them in the same
two equal columns (a team member's day and calendar side by side), CSS
only ("Home on one screen on a tablet" in theme-cfa.css). Tests:
`tests/test_tablet_home.py`. A computer is as it was; an iPad upright
(under 860px) is as it was.

## Set Ups, the view for each role

What Set Ups opens on (Tim, Dec 24 2026: "a beautiful, sharp, easy to read
setup view, and then separately a really useful and easy to use setup build
function"; "about 16 positions", all in sight at once; "some distinction to be
had between a team lead view and a trainer view and a team member view"; he
picked "Yes, build it" on the mock-ups; project files, `setups-elite/`).
`static/js/setups-view.js` (prefix `sv`, loads after setup-rules.js),
`static/css/setups-view.css`. It answers "Where am I assigned?" and "Who needs
help?". One daypart a screen, its zones in the same place for everyone, in
three depths (`svRole`).

The look (Tim, Dec 25 2026: "View looks almost too simplified. My fear is
losing details that currently exist"; strong zone colors were "Don't love the
colors", and of four palettes he picked C, "Soft"; project files,
`setups-elite/round-4/`): each zone keeps its own color turned down to a pastel
with a dark ink of the same hue (`--zone-<z>-soft`, `-ink`, `-tick` in
theme-cfa.css and dark.css, read through the zone's class as `--zs`, `--zi`,
`--zt`). Only a zone wears one; red and amber stay for what needs someone and
who isn't in yet. The parts of the day are their names in the slab, the open
one in ink. A leader's row (`svRowHtml`) is the spot on its zone's color, the
person's PEA dot and name, how they stand (`svStands`: in at 11:00, the row
amber until they are; leaves 1:30; a hand-off with its time; on a break and
back when; off today; not scheduled; left at 12:00, red), then what stands with
them (their trainee and Day N, Pair, Plan, Lead, a note, a break to come), and
where they go at the next change (`svGoes`: the next spot with its zone's tick,
No spot in red, Home, Stays). The marks are in the order they matter and one
that doesn't fit is left to the sheet, never cut. A detail Set Ups already
says is never dropped from a row for tidiness. On a phone the line over the
floor says who leads and how long is left (a tap opens the lead's sheet; the
three names wait for a bigger screen), and sixteen rows share the height
between it and the bar (`--sv-h`), so they are under 44px there.


- A Team Member: a card in their zone's color (their spot now, what is next,
  when they go home, who is with them, a new hire's trainer, the last note on
  their spot), their own zone ringed and their tile in ink, the clean floor: a
  band a zone, a name a tile (who isn't in yet, on a break or left said
  quietly). No scores, nothing red, nothing to tap but a note.
- A Trainer: their trainee on the card, the leaders' rows, the change coming up
  and who could cover a spot. To read only, nothing in red.
- Team Leads and up: who leads (daypart-leads.js), what is still to place in
  red on each part of the day, who could take an open spot on its own row, and
  the fix on the sheet: Place, Cover, Trade, Hand off, Someone else (the picker
  as it was), Note, Off the roster.
- A device nobody signed in on: the leads and the clean floor.

"1:00 change" at the foot (`svChange`) is who moves, comes on, goes home and
still has no spot, each with one button (`svFixes`). Who could cover
(`svCovers`): someone with no spot first, then people on spots that matter less
(the positions' own order), by score there; never a new hire with a trainer,
their trainer, or anyone on break or gone. Someone whose shift ended reads
"Left at 12:00", red for leaders. Every change is one step with Undo on the
strip for eight seconds (`svEdit`, `svTakeBack`), which leaves alone what
another phone changed since. A spot's short name (`svLabel`: "Bag 1", "Primary
3") is on the screen only; the saved names never change.

Build (Team Leads and up) is the other half (Tim, the same day: "a really
useful and easy to use setup build function", several parts of the day at once,
"more flags warning about things like a team member being in the same position
for longer than 3 hours, or P suggestions"). `static/js/setups-build.js`
(prefix `bd`, after setups-view.js), `static/css/setups-build.css`. It took the
day's cards' and Coach's place (`SU_BUILD_CARDS` true brings them back; their
code stays in setups-board.js). A spot a row, a part of the day a column: a
phone has the screen to itself (no header, no bar), three columns at a time and
16 rows, a swipe for the rest; a computer has the whole day with the checks
beside it, the parts already over narrower. A zone is one block down the side
in its own soft color; who leads each part is under its name. Amber with its
hours is one position too long, red is open. A name tapped, then another in the same column,
trades them; drag and drop does the same; a tap on a part's name opens who
leads it. Done goes back to the view. A phone or an iPad always opens on the
view; a computer opens on Build for leaders and keeps the last pick
(`cfaBudaSetupsOpen`). The week strip opens from the date on a phone.

The checks (`bdChecks`, from now to close): a phone and an iPad have three
counts at the foot (To place, Too long, PEA ideas) and a tap goes through that
kind one at a time; a computer has the next one's card beside the day and the
rest listed under it. The change is shown in its place in ink before anyone
says yes (`bdAsFixed`), Leave it goes to the next, and each has the one button
that fixes it and Undo:
Needs someone (red; `svFixes`: a captain's spot is kept for a leader, moving
one over and someone with no spot into theirs when that works), Too long in one
position (amber; over three hours in one position, over three and a half
outside; in the kitchen, where Lunch alone is three and a half hours, only from
two parts of the day in a row; never a new hire on the position they are
learning, nor whoever leads the part, who works a spot they step away from),
and PEA suggestions (blue; someone half a point stronger on another's spot, or
a last PEA there over 30 days ago, which "Got it" puts away for the day on that
device). Fill (Team Leads too) fills every open spot from now to close, keeps
people under three hours in one position where it can, trades among the people
it placed itself when it can't (`bdSmooth`), and never moves anyone a leader
placed. The three hours, the kitchen's rule and what counts as stronger are the
build's picks until Tim changes them.

Trainers read `/api/setups/pea` and `/api/setups/newhires` for this (scores
they already see on PEAs; names and day numbers, never a plan). The kitchen's
side carries Spanish. Tests: `tests/test_setups_view.py`,
`tests/test_setups_build.py` (the page's own scripts in node,
`tests/setups_view_runner.js`).

## Who leads each part of the day

The hub names the front's leads (Tim, Dec 24 2026: "Rules for who leads each
day part would be a good one to tackle"; of the mock-ups he picked A, "On top
of Set Ups"; project files, `daypart-leads/`): `daypart_leads.py` (the rules
and `/api/leads/week`, `swap`, `seen`), `static/js/daypart-leads.js` (prefix
`dl`), `static/css/daypart-leads.css`. It answers "Who is leading?". Morning
is Early Breakfast to Lunch, Afternoon Transition and Mid, Night Dinner and
Close (`BLOCKS`). A Team Lead on for the whole part leads it, else whoever is
on for most of it, handing over where shifts change; two or more, whoever
leads no other part that day, then the smallest share of the parts they could
have led in four weeks (`SHARE_DAYS`); a PEA score only breaks a tie (Tim:
"Break ties only"). Named as the schedule comes in; someone off the schedule
on the day moves the next one up. The rules' details are the build's, shown to
Tim in the rules doc.

Never say why someone was picked, on any screen (Tim: "I would say not to
explain why someone is being picked").

Three names sit on top of Set Ups (`dlRowHtml`), for everyone; a tap opens the
part's sheet for Team Leads and up: who is on, Swap in, what happened.
Directors and the manager PIN change a lead ahead, Team Leads on the day only
(Tim: "director ahead team lead day of"); the server holds to it. A swap on
the day by someone else is a row on each director's Needs you until their Got
it (`dlNeedsYou`, `leads` on `/api/home/lines`; a row there may carry its own
buttons, `acts`), as is a part of a day to come with nobody. "The week" opens
the board: each part of each day, turns in four weeks, and assigned against
who led, with who changed it, when and what happened (Tim: "keep track of
assigned vs actual shift leadership"). Never on Home; no phone alert yet.

Only the server writes a day's `Lead Captain` in `posAssignments`, today on: a
page's own change to one is dropped (app.py `_lead_captain_ops`), and Fill
never picks one. Timers, zones, the huddle and the rest read it where they
always have (`dlLeadOf` on the page). Everything behind it is events under
`leads/events/<id>`, never a saved-state section. The kitchen has no lead.
English only. Tests: `tests/test_daypart_leads.py`.

## Edit Home

Each person picks what shows on their own Home (Tim, Nov 25 2026, from the
proposal he approved): "Edit Home" under the card (and on the Me page)
opens a sheet of their sections, each with a switch and a handle to drag
it into place (Tim, Nov 30 2026: drag and drop, not arrows; the arrow keys
move a row from its handle), and Reset to default (`static/js/home-edit.js`;
the model is "Each person's own Home" in right-now.js, `RN_LAYOUTS` per
role and `rnItemOf`, which puts each line in a section by where it taps
through to). Fixed for everyone: the greeting, the quote, the banner, a new
hire's card, the way to sign in. A hidden line that needs someone (tone
`bad` / `flag`) shows anyway. A director's list has a "More about today"
line: what sits below it folds. Nothing changes for someone who never
opens it (an empty order is the card's own order); a section added later
shows in its default place (`rnOrderOf`). Only someone signed in by name as
themselves (`rnMayEdit`): not the shared PINs, a signed-out device or View
as. Kept on the phone first (`hubHomePrefs`, marked unsent) and sent to
`/api/me/home`, one record a person under `homePrefs/<Pass id>` in Firebase,
never a saved-state section; the server's copy wins once nothing is unsent.
Under each person's own sits their role's default (Tim, Dec 6 2026:
directors "set (and lock) each role's default Home"): a director signed in
by name, or the owner's Google sign-in, opens "Set each role's Home" at the
foot of their own sheet and sets the order, what is hidden and what is
locked for Team Members and Trainers, Team Leads, the Admin Team and
directors (`/api/home/defaults`, one record a layout under
`homeDefaults/<layout>`, never a saved-state section; it rides on
`/api/me/home`'s read, kept on the phone as `hubHomeRoles`). A person's own
order and switches still go over it (`rnEffectivePrefs`); a locked section
stays as the director set it, on or off, and their sheet shows a lock in
place of its switch. Reset to default goes back to the role's; View as
shows the person's own choices over the role's, read only. No default set,
nothing changes.
The banner can be chosen too (Tim, Dec 8 2026: "it'd be nice to give the
option of customization to the team. I really don't want to add decision
fatigue though, because only a minority of people will go in and customize
to that level"): one folded line on the sheet, "Banner: Automatic
(recommended)", that opens a short list (`RN_BANNER_PICKS` per layout, only
sections already on their list). A pick turns that section's line into the
banner (`rnApplyBanner`, after `rnApplyPrefs`) and takes the row away;
what needs them still wins (a red banner, a break, their zone), and a pick
with nothing to say today leaves it Automatic. Kept as `banner` beside
their order ('' is Automatic; app.py `_home_banner`); Reset to default
clears it; View as shows theirs; not on a role's default.
A new line on the card needs a section in `rnItemOf` and on its role's list
(the tests check). Kitchen side carries Spanish (glossary). Tests:
`tests/test_home_edit.py`.

## Zone Resets

The Zone Resets page under Lists (`static/js/zone-page.js`, "Zone Resets: the
page" in theme-cfa.css; Tim, Nov 23 2026: "a lot of information and nothing
stands out") is three steps, each one screen, in Home's language. The day:
the five handoffs, always in the day's order, each wearing its time of day
(its sky and start time) and saying where it stands (done, now, next, not
finished); the one that's up is the bigger card. A tap opens a handoff: its
zones as tiles, who owns each, how far along, a zone nobody owns in red. A tap
on a zone opens its list on a sheet with big rows to tick. Nothing opens by
itself, and the handoffs don't move with the clock (both were Oct 18 2026
calls Tim reversed). Kept: a zone's last tick closes it and says what's left;
Home's "zone" lines open their handoff. The helpers Home and Set Ups read
(owners, completion, the current handoff) stay in `zone-reset.js`, in the
first group of scripts; the page itself loads with the rest.

Two views of the same three steps (Tim, Nov 23 2026: "Red flags should not
be visible to team member. Reduce as much noise for team members as
possible"). Leaders (Team Leads and up, a manager session: `zrLeaderView`)
see the whole picture: the day's share done, the Lead Captain, what needs
someone in red (no Lead Captain, zones with nobody, a handoff not finished),
Hand off, who ticked what. Team Members, Trainers and a
device nobody signed in on see only what they act on: the handoffs and where
each stands, their own zone first and marked in ink ("Your zone"), the other
zones with whose they are, the list. Nothing in red but "now"; no counts of
what's wrong, no Hand off. The last six days and their star show to
everyone (Tim: the team should have them). Anything new on this page goes on
the leaders' view unless the team acts on it. From 860px (an iPad, a computer; Tim, Dec 8
2026: his iPad's page "looks a little blank and empty") the day also has
nine marks on each handoff card, one a zone, and under them "Who has each
zone", every zone at every handoff (who, how far, done; a tap opens that
zone's list and closing it goes back to the day), beside the last six days
and, for leaders only, which zones got left most over the days the phone
holds (`zrBoardHtml`, `zrRecentHtml`). A phone keeps the page as it was. Tests:
`tests/test_zone_reset_flow.py` (runs the page in node) and
`tests/test_zone_owners.py`.

Zone reset leaders (Tim, Dec 8 2026: "Leaderboard for zone resets, who is
the best at completing them"; `zrLeadersHtml` in zone-page.js, "Zone reset
leaders" in theme-cfa.css), on Scoreboards → Zones since Dec 8 2026
(`sbRenderZones`, with Zones this quarter under it on the full site), and
Zone Resets keeps one line to it under the last six days,
This week or Last week. A person's resets are the zones they owned at each
handoff (`zrZoneOwners`: their Set Ups spot, a zone handed to them, Final
Check for the Lead Captain), today's only once its hour is over; the score
is the share of those zones' items ticked, whoever ticked them, so more
shifts is no head start. Three resets at least (`ZR_LB_MIN`) and something
ticked to be on the board; ties go to zones finished, then resets. Leaders
see everyone, then who is under three and who hasn't started (folded); the
team sees the top five and their own row and one line on what's next, never
who is behind. Read from the ticks and Set Ups the phone holds (14 days), so
nothing is saved; a month or more would need owners kept in the nightly
tally. English only (front of house). Tests: `tests/test_zone_leaders.py`.

The Leader Transition List is off the hub for now (Tim, Nov 23 2026: it
wasn't being used and added clutter; it comes back when list execution is
stronger or leaders ask for it). Its pill, its page and its row in the
leaders' weekly report are gone. Its items (`fohLeaderTransitionItems`) and
what was saved (`fohLeaderTransitionChecked`, `fohLeaderTransitionDate`,
`leaderTransitionHistory`, still in `STATE_SECTIONS`) are kept and still
loaded and saved as they are, so nothing on the server changes. Don't bring
it back without Tim asking. Neither it nor the OE Walkthrough (hidden since
Sept 2026) is a Huddle quick pick. Tests: `tests/test_leader_transition_off.py`.

Colour has three jobs, kept apart so a page sorts itself at a glance (Tim, Nov 4
2026): brand (red acts and limits, navy sums up and labels sections), status and
identity. Status is the token set at the top of theme-cfa.css: `--good`,
`--warn`, `--bad`, `--info`, `--off`, each with `-ink` (text on the page),
`-fill` and `-line` (a washed card and its edge) and `-bright` (text on navy).
Never type a new green, amber or pink hex into a stylesheet or a script; use
the token, and dark.css already carries its dark value (a rule on the tokens
needs no dark twin). Identity colours are the zones (`--zone-*`, one colour a
zone on both sides of the house and in Coach) and the daypart skies (`.su-col-*`).
Cards share `--card-shadow`; section labels in small caps are navy (`--eyebrow`).

The day look (Tim, Nov 23 2026, picked from the palette options): a soft cool grey floor
and white cards that float on `--card-shadow`, a pale blue band (`--band`, navy
ink; the deep navy was too strong) that melts into the floor at its lower edge
(no line, no rounded corners) across the
top that is the header plus the tab row (the header alone on a touch screen),
and a pale blue inside each card (`--inset`, `-strong`, `-faint`, `-track`,
`-line`) on its rows, headers, tracks and pills. The band is light only;
dark is Midnight (deep navy ground, `#142238` cards; dark.css). The waste chip
and the initials badge sit on the band as they always did. The title
("Ops Hub Buda", top left) is a link home: it presses the Home tab
(navigation.js), and a new-tab click opens the front page. Never put a tan or
cream back: the ground is the cool grey, cards are white, tints are the cool `--inset` family.

One look, page by page (Tim, Dec 23 2026: "check for a completely uniform
UI, functionality, color scheme ... elite UI and uniformity"; an audit of
every page, about 210 items). What came out as house rules: "selected" is
ink everywhere, segmented tabs, day strips and chips included (never navy,
red or a white tile); the toast is one ink strip above the bar, in sentence
case with no tick; figures line up (`"lnum" 1` on everything, the slab's
old-style numbers are off); a pill row on a phone scrolls its open pill into
view (`hubPillInView`); marks are drawn icons, never a typed cross, tick or
warning sign; people read "Team Lead", never "Team Leader" or "TL" alone,
and American spelling. A page's own stylesheet needs no dark twin: its dark
values are generated into `static/css/dark-pages.gen.css` by
`python3 tools/dark_css.py` (run it after changing a page's colours; the
tests check). Tests: `tests/test_dark_mode.py`.

Shorter phone pages (Tim, Dec 23 2026: "I don't like how much scrolling we
always have to do on the phone version of so many things"; he picked Waste A,
Food Safety B and Prep Board B; project files, `uniform-look/`; "Shorter
phone pages" at the foot of theme-cfa.css, up to 600px only). Waste is three
tiles across with no price on a tile (a unit that isn't "pc" is still said).
An answered Food Safety check folds to one line, both languages, a tap opens
it to change. A Prep Board item is one row (name, count, +1 / +5, the number
to make); a tap on the name opens the forecast, who counted and −1, and the
arrow by the date how the numbers are worked out. Tests:
`tests/test_short_phone_pages.py`.

A way out of every sheet, always in sight (Tim, Dec 23 2026, stuck on a
Trials sheet that filled his phone: "Can't navigate off this"): a sheet with
no close button in its head gets a round one just above it from the shared
rule in theme-cfa.css, drawn on the `.overlay` itself, so every overlay must
close on a tap on itself (`e.target === el`). One with its own keeps its head
in sight as it scrolls, and marks its overlay `has-close` if it isn't a
`su-pick` or `si-sheet`. Tests: `tests/test_sheet_close.py`.

A device's date is checked before anything old is cleared (the same audit:
a leader's device set two weeks ahead would have cleared the store's Set
Ups for everyone). `deviceDateTrusted()` in storage.js: the load's upkeep
waits until the device agrees with the server's clock within 12 hours; any
new clearing by age goes through it. A page that seeds starter data waits
for the saved state first (`pbSavedHere()`, prep-board.js). Tests:
`tests/test_upkeep_safe.py`.

## Tasks

Off every tab for now (Tim, Dec 4 2026: "No one is using it right now so
its just taking up precious realestate ... It will definitely be a future
feature so we can still keep it in the hub, just not on any tabs"). One
switch, `TASKS_SHOWN` in launch-mode.js (`pass_api.SHOWN` says the same),
takes off the computer's tab (`tasks-off`), the bar, Hub, Home's ticket
lines and their Edit Home choice, Profiles' Tasks line, the badge count and
its calls to `/api/pass`, and the Elite Ticket badge for anyone who hasn't
earned it. The page, its address (`/tasks`), the API and every ticket are
kept; `true` brings it all back as it was. Tests:
`tests/test_tasks_hidden.py`.

Roles and the computer's Tools tab went the same way that night (Tim:
"lets hide roles as well ... Same with tools"): `ROLES_SHOWN` takes Roles
off its tab and Hub (the page and `/roles` stay, Team Leads and up);
the Tools tab is gone for good since Dec 8 2026: the Prep Board is under
Lists, Know the Numbers under Scoreboards, the Forecast under Plan.
CEM Insights is off the site (`CEM_SHOWN`; "we don't need that
functionality at all right now"): no pill, no Hub row, no Guest Obsession
link, and `/numbers/cem` opens Home; its code, the CEM uploads in Manage and
the saved months (`cemEntries`) are kept. Each switch's `true` brings it back.

The Tasks tab is the Pass (`pass_api.py`, `static/js/pass-engine.js`,
`static/js/pass.js`, `static/css/pass.css`; Tim, Oct 28 2026, from the "The
Pass" design): a leader hands a ticket to one owner with what done looks
like, why it matters, a due time, an authority level (1-5) and check-ins; the
owner says it back (or asks for another time), checks in, turns it in with
proof; the leader verifies it (meets / elite) or sends it back. A director or
the manager PIN can delete any ticket, at any step (Tim, Dec 3 2026: old
test tickets; "Delete this ticket" at the foot of the ticket, asked twice):
a `delete` event, kept with the ticket's number and title, that `fold` drops
the ticket on (numbers are never reused). The one who handed it off still
has Cancel ticket, now in plain sight under Manage. My tickets /
Waiting on / Rail / Team (directors). Tickets are folded from events, one
Firebase record each under `pass/events/<id>` (photos apart under
`pass/photos/`), never a saved-state section, so it never touches
`/api/state/sync` or Set Ups. The rules live twice, `fold` in pass_api.py and
in pass-engine.js, and must stay the same (tests/test_pass.py runs both). Who
someone is comes from the hub's session (app.py `_pass_me`); who can be handed
work is the PIN list plus the Directors list (`_pass_people`). Team Leads and
up hand work off; Team Members and Trainers see only their own tickets.
Spanish is a per-device EN / ES switch on the tab (not a BOH side): its
phrases live in the glossary's Tasks section and go through `T` / `TL` / `V`
/ `TT` in pass.js. Tests: `tests/test_pass.py` (rules, API) and
`tests/test_pass_tab.py` (wiring, look, every phrase in the glossary).

## Who can send and read each form

Manage → Forms, for every form, built-in ones too (Tim, Dec 17 2026: "how
do i change access to form to different levels"; he picked a setting on
every form): a form is a row ("Sends: … · Reads: …", "Changed" when it
isn't as built), a tap opens two rows of buttons. Who can send it:
Everyone (signed in), Trainers and up, Team Leads and up, Directors and
Admin (anyone who opens Manage). Who reads what's sent: the Forms inbox
(directors, Admin, the manager PIN), Directors and Admin, Directors only;
narrower than the inbox is `sensitive` (Mine shows steps, no notes).
Widening a read past how it was built asks first (`hubConfirm`). Only a
director changes it (`session['director']`, never the shared manager PIN);
everyone else sees the rows read only. A form nobody changed keeps what it
was built with (`default_access`: leaders-only is Team Leads and up, a
sensitive form directors only, the injury report directors and Admin);
a change is one record under `forms/access/<form>` (back to as built
deletes it), never a saved-state section, kept in memory `ACCESS_KEEP`
seconds. The server checks every send and read (`_may_send`, `_can_read`);
the Forms tab lists only what the person can send (`fmLevelOk`, read from
acUser / launchManager so View as follows). An added form's builder no
longer asks who fills it out: it is set on the same list. Leader-only
questions and choices stay a leader's. English only (Manage). Tests:
FormAccess in `tests/test_forms.py`.

## Forms attachments

A ticket in the Forms inbox (a submission, read by those `_can_read` lets
in) takes files at any time after it came in (Tim, Dec 3 2026: "pdfs,
invoices, and anything else ... permanently kept and stored for long term
record keeping"): PDF, photos, Word, Excel, CSV or text, up to 10 MB each,
40 a ticket, told by their first bytes, never their name. The bytes go to
Firebase under `forms/attach/<att id>` in chunks, read back and checked by
SHA-256 before the ticket lists them under its own `attachments`; never
Render's disk (a deploy wipes it), never a saved-state section. A phone
photo over 2 MB is saved at 2400 px; documents are kept as they are. Nothing
is ever erased: a director (only) can remove a file, which asks why first and
only sets it aside (`removed`: who, when, why; listed under Removed, opened
by directors only) until a director puts it back (Tim, Dec 3 2026: "a
director should be able to remove a file but it should have a fail safe").
A step that changes a ticket updates only its own keys so files stay.
Opening one goes through the ticket's own check, so a sensitive form's files
stay with directors. A form's own file questions take the same kinds (PDF,
photo, Word, Excel, text; 4 MB each, the name rides in the data URL), and the
Repair or Supply Request has one ("Quote, invoice or manual"). Tests: the
Attachments and SubmittedFileKinds tests in `tests/test_forms.py`.

## Approved vendors

Which vendor to call for what's broken (Tim, Dec 11 2026: "We've had an
issue with calling out the wrong vendors and paying way more than we should
because of it"). First "no page, a suggestion on the ticket", then "we
should have a page with our list of approved vendors ... We do still want
to have the suggestion card on the form submission": both
(`static/js/vendors.js`, prefix `av`, `static/css/vendors.css`,
`vendors_api.py`). The page, `/vendors` under Requests ("Approved
Vendors"): "What needs fixing?" searches the kinds of need by name, words
and vendor (`avFind`), the kinds as rows under Kitchen equipment / The
building / Everything else (`AV_GROUPS`), each saying who to call or "No
approved vendor yet"; a tap opens one (`/vendors#<id>`, a step back undoes):
Call first on a navy banner, what we pay, before you call, a tap to call,
the backup, "Don't call for this" with why, and the words that suggest it.
The card: a ticket in the Forms inbox from a form with `vendorHint` (the
Repair or Supply Request, not its supplies) has "Approved vendor" under its
answers, through the engine's `ticketExtra`: the kind of need from the
ticket's own words (`avMatch`; "What is broken?" counts three times, whole
words only), the same Call first, backup and Don't call. "Not this?" picks
another kind, kept for that ticket (`pick`). Both edit the same list: a kind
of need is changed, added or taken off on the page or the card. The starting
kinds (`STARTING_NEEDS`) carry words and no vendor: never type in a vendor
the store didn't give. Team Leads and up read the page; the keepers
(`_turnover_access`: a director, the manager PIN, the Admin Team) change it
and see the ticket card and picks. Events under `vendors/events/<id>` in
Firebase, never a saved-state section. English only. Tests:
`tests/test_vendors.py`.

## Where a request stands

Forms shows the team how far along each request is (Tim, Dec 11 2026: "make
it plainly obvious which items have been moved to in-progress, done ...
visibility from our team to know what tasks she is working on and the
progress of each one"; Aaliyah, the Admin Team, moves them). The steps are
Sent, Seen (marked by itself the first time someone who reads the inbox
opens it), Working on it, Waiting (on a vendor, a part, an approval, a
director or something else: `waitingOn`, `WAITING_ON` the same in
forms_api.py, forms-engine.js and form-board.js) and Done. Forms has Send a
form, All Tickets (the Board; Tim, Dec 12 2026: "change 'board' to 'All' or something
that makes more sense", then "Can we change \"Team\" to \"All Tickets\"", `FM_BOARD_NAME`), Mine and, for those who read submissions, Inbox; it opens on
Send a form (Tim, Dec 12 2026), the Admin Team's on the Inbox. Send a form
starts with Most used (Tim: "a little more easy to see and more accessible
for the team"): four tiles, Something's broken, We need supplies, Fix my
time punch, Ask HR (`FM_QUICK` in forms.js; a tile's `preset` fills the
form's first answer, the engine's `openForm(def, , , preset)`), hidden while
searching; over it, for someone signed in by name with a request still
open, one line, "2 of yours are open" and where the newest stands, a tap to
Mine (`fbMineLine`, Mine's own read). Forms is always one of Hub's go-tos
for everyone who can open it (`GOTOS_PINNED`). Not on Home (Tim, Dec 12
2026: "there is already too much clutter on the homepage. We have to be
really intentional with what gets added to the homepage"). The Inbox lists open requests
under their step with the next one a tap on each row (Start it, Waiting…,
Back on it, Done); Waiting asks what on and takes a note. The Board
(`/api/forms/board`, everyone signed in by name or the manager PIN) is
Repair or Supply Requests only (`BOARD_FORMS`; Tim: "Only repair or supply
requests should go on the shared board for now"): a navy banner with what
is being worked on and the counts, then Working on it, Waiting, New, and
Done this week folded; the latest note and who moved it, never who sent
it. Mine (`/api/forms/mine`, someone signed in by their own name) is
everything they sent with every step and note; an anonymous report never,
a sensitive form's steps without its notes. A tap on one opens it in place (Tim, Dec 12
2026: "click on the ticket and see the full details of it"): What you sent,
its answers and photos drawn by the inbox's own read-only `answers`
(`answersOnly` mounts no list), from `/api/forms/mine/<form>/<id>` and its
files from `/api/forms/mine/file/...` (`own`: the sender's own, signed in by
name, never an anonymous report; opening it never marks it Seen), then
Where it stands. The Board (All Tickets) keeps never naming who sent it. The reads are kept in memory
`SUBS_KEEP` seconds and dropped on every write (Database downloads). A
`vendor` on a ticket shows on both, kept for the approved-vendors work.
`static/js/form-board.js`, `static/css/form-board.css`, prefix `fb`. English
only for now. Tests: `tests/test_form_board.py`.

## Feedback on Ops Hub

One of the Forms, not a feature of its own (Tim, Dec 7 2026: "Can we just
make it one of the forms? I don't want to add a completely unique
functionality"; the why is Linear TIM-107: leaders shape the hub before
rollout, and most past feedback was about getting around). `hub_feedback` in
form-definitions.js, under its own section "About Ops Hub": What kind (Bug,
Confusing, Idea, Love it), Which page (filled in with the page they were on
before Hub or Forms, `hubFeedbackPage` in bottom-nav.js; a page counts once
it was in view a moment), the note (1,000 characters at most), a screenshot
if they like, and their name (filled in for someone signed in by name;
`default` may be a function, asked each time the form opens). Everyone can
send it; it reads in Forms → Submissions like every form (directors, the
manager PIN, the Admin Team) with its New / In progress / Done and a note.
Hub has a Feedback tile that opens it, and `/forms#feedback` opens it from a
link. Tests: the Feedback tests in `tests/test_forms.py`.

Every form takes a sign-in to send, and starts with your name (Tim, Dec 7
2026: "Can you offer an autofill option for names on forms? Form completion
should require someone to be signed in"): signed in by name or the manager
PIN (`_signed_in` in forms_api.py, 401 otherwise, a shared device included);
signed out, Forms says "Sign in to fill out a form" and a tapped form opens
once they have (`fmPending` in forms.js). Every `role: 'submitter'` question
starts as the signed-in name (`me` on the engine's mount), still free to
change. An anonymous report still keeps no name. Tests: SignInToSend in
`tests/test_forms.py`.

## Applicant Questionnaire

The store's Google form, rebuilt as one of the Forms (Tim, Dec 17 2026; he
picked "its own page, no sign-in"): `applicant` in form-definitions.js,
filled in by someone applying before their 1:1 interview, at `/apply`
(`static/apply.html`, `apply.js`, `apply.css`, prefix `ap`; app.py
`serve_apply`): the one form alone, no hub around it, English with the
engine's Español switch, nothing kept on the device (a store iPad). It is
the only `public` form: forms_api.py takes it with no sign-in (no files),
and `/api/forms/submit` is in `OPEN_API` so Require sign-in doesn't stop
it; every other form still answers 401 signed out. Sensitive, read in
Forms → Inbox by directors and the Admin Team (`ADMIN_READS_SENSITIVE`),
not the shared manager PIN. In Forms only leaders see it, and a leader's
name never fills the applicant's. The words are the Google form's; the
women's and men's pant and belt sizes show after one pick (`fit`). Tests:
ApplicantQuestionnaire in `tests/test_forms.py`.

## Certification Review

One of the Forms (Tim, Dec 17 2026: "a form for certifying team members"):
`certification` in form-definitions.js, under Team & HR. The leader's record
that someone is ready for certified pay: who and as what (Certified Team
Member, Trainer, Team Lead, Director; Front or Kitchen for a Team Member),
1. the evaluation's overall score on the 3-point scale and a picture of the
paper evaluation (photo or PDF, four at most), 2. Pathway done (if not,
which are open), 3. green on every PEA (typed: the profile's Next level card
shows it), 4. ready to proceed or not yet, 5. areas to focus on (IDP), then
the leader's name. Team Leads and up send it; sensitive, read by directors
and the Admin Team (`ADMIN_READS_SENSITIVE`), not the shared manager PIN;
Manage → Forms can change both. English only.

The pass and the Admin Team (Tim, Dec 17-18 2026: 2.5 or better, every
required item yes and ready to proceed "sends to the admin team a
notification of sorts"; "once the admin team completes their portion and
confirms ... it will officially switch that team member over to the
certified version of their position"): the server decides the pass when it
is sent (`cert_result`, `passed` on the record; the form says the same
before it is sent, `certMissing`). A pass waits for the Admin Team as one
row on Needs you and a count on Admin (`crtNeedsYou`, the `certifications`
row in `ADMIN`, both from `certs` on `/api/home/lines`; never Home), and its
ticket in Forms → Inbox carries the changes to make (`CERT_TODO`, the card
`crtTicketCard` in static/js/certification.js), in order: the pay rate for
the next pay period; tell them when their new pay starts; the approval,
only once the pay rate is ticked (`CERT_BEFORE_APPROVAL`); then, once
approved (`CERT_AFTER_APPROVAL`), CFA permissions changed for the new
level, passwords and keys handed over (a Team Lead's or Director's only,
`CERT_KEYS_LEVELS`) and announce it to the team (Tim, Dec 23 2026:
"communicating to the team member when their pay rate change will take
affect, communicating to the team a celebratory message"; "CFA permission
changes relevant to the persons new level", "access to passwords and keys
if they are becoming a leader"). Starting a Team Lead trial has its own
checklist, not this one. The two
messages are written on the card to copy (`crtMessages`; the hub sends
nothing itself): the start date is their pay rate marked Certified on the
HR file (app.py `_cert_pay_starts`, the date only, never the rate), else
"the next pay period"; the announcement names no score. The approval sets their level on Profiles (`set_level`, app.py
`_cert_set_level`, the same record Profiles' own Level writes, marked
`from: certification`); the ticket is Done when every step is, and taken
back, the level they had returns and the ticket reopens. Their profile's Next level card
then shows the next role and its steps (team_extras.py `NEXT_LEVEL`), and
stars sit by their name on Profiles, their profile and the Me menu
(`crtStars`: one for a Certified Team Member, two for a Certified Trainer,
three for a Certified Team Lead). Tests: CertificationReview and
CertificationPass in `tests/test_forms.py`.

## Hospitality Supplies

The hospitality kits' supplies (Tim, Dec 6 2026, from the Admin Team's
"Hospitality Ordering" document; he approved the mock-up: "Yes build it
please"): a page under Lists, `/lists/hospitality` (`hospitality_api.py`,
`static/js/hospitality.js`, `static/css/hospitality.css`, prefix `hs`, drawn
with trials.css's `tr-` pieces), for Team Leads and up (`hsShown`, Safe
Count's rule). The orderers (`_turnover_access`: a director, the manager PIN,
the Admin Team) get This month: the order for next month's kits, due on the
order day (the 15th), every monthly item and every waiting ask as a line
with a Buy button to its store page, a tick as each is bought (kept on the
device, `cfaBudaHospDraft`, until it's placed), a tap to change how many or
the price or skip it, the total against the budget, Mark the order placed,
then what arrived. A placed month's later asks go on an extra order. Past
orders; The list (items, prices, links, budget, kits, order day; the
starting list is the document's, word for word: `STARTING_ITEMS`). Team Leads
ask for the "as needed" items (or something else) and see where their asks
stand; any of them marks what arrived. Home: one line (`hsHomeRow`, section
`hospitality`) for the orderers from `remindDays` before the order is due
(red once late) or while asks wait, and for whoever asked when it was
ordered or arrived. Forms' Repair or Supply Request points leaders here
(an `info` with `go`, `leaderOnly`). Events under `hospitality/events/<id>`
in Firebase, one record each, never a saved-state section. English only;
the Home line carries the kitchen's Spanish. Tests: `tests/test_hospitality.py`.

## Waste by period

The Scoreboard's Waste panel has one card for everyone, under Today's Waste
(`static/js/waste-period.js`, `static/css/waste-period.css`; Tim, Dec 3 2026:
"specify the day, week, month, trends, different views"): Day / Week / Month
(weeks Monday to Sunday), ‹ the period › with the device's date picker on its
name, the total against the period before (to the same point while it
runs), Front and Kitchen, days under the daily limit, a bar trend (two
weeks, 13 weeks, or each kept month; a tap opens that period), and one view
at a time: Items, Categories, Dayparts, Days. A team device holds two days
of entries, so it reads the kept 90 days from `/api/waste/rows` (a row per
day, side, item and quarter hour; no initials, no ids); a manager's device
uses its own log. The directors' Waste Summary (waste-dash.js) follows the
same period and side; there is one date picker for waste. The kitchen's
Spanish shows while the device's Waste side is Back. Under it, Streaks and
patterns (Tim, Dec 6 2026: the foot of the page still had the old look;
`wpPatternsHtml`): the under-the-limit streak for everyone and Food
Safety's for a manager (`sb-not-waste`), then an average day for each
weekday from the finished days kept, on the side picked, as the trend's
bars. It replaced Active Streaks (the OE Walkthrough's went with the
walkthrough), Waste Trend (the card above compares at the same point; its
month set a month so far against a whole one) and Day-of-Week Patterns.
The directors' Waste Summary sits under a "For directors" label. Custom
(Tim, Dec 6 2026: "i need a custom option"): From and To, each the device's
date picker, Last 7 / 30 / 90 days a tap away, inside the 90 days kept
(`wpCustomRange`; earlier dates aren't on the server). It drives all the
others do, the Waste Summary too, against the same number of days just
before (said plainly when those aren't kept); its trend is a bar a day up to
31 days, a bar a week past that, and a tap on a bar opens that day or week.
Tests: `tests/test_waste_period.py`.

## Whose waste the tiles show

Your own on your phone, everyone's on a shared device (Tim, Dec 23 2026: a
new hire opened Waste, took what others had logged for their own taps and
subtracted it all; "yours only shows yours personally, but if it's a shared
iPad, like the waste iPad, then it shows everybody's"). Someone signed in by
name on a device that isn't a shared store device counts, takes off and
types over only what they logged (`wasteMineOnly`, `wasteCounts` in
waste-log.js; the recent entries too); a store device (whoever is signed in
on it), the manager PIN and a device nobody signed in on have everyone's.
A line over the tiles says which. Team Leads and up have Yours / Everyone's
there to fix a count, Yours at every load. The day's total, the header chip,
the deadlines and every report stay the whole store's. What is taken off is
kept through the next day (`wasteRemoved`, in the `waste` section: who
logged it, who took it off), except your own tap fixed within ten minutes;
Team Leads and up see it as Taken off at the foot of the page with Put back,
which restores the entry at its own time, still signed by whoever logged it
(`_waste_logged_by` in app.py). Tests: `tests/test_waste_yours.py`.

## Waste by weight

A waste item can be counted by weight (Tim, Dec 11 2026: "add weight as a
unit option so I can just add it in opshub directly"; nugget waste by the
pound, which month-end converted by hand). Manage → Waste offers lb and oz
as units beside pc, portion and the rest (`WASTE_WEIGHT_UNITS`); its cost
is then per pound or ounce. On the logger a weight item (`wasteByWeight`)
opens the count sheet on a tap, never adds one per tap and has no minus:
the weight is typed to the hundredth (`wasteRound`), the steppers move a
quarter, the quick buttons +0.5 / +1 / +5. Entries keep the same shape
(`qty` is the weight), so every report reads them as before. Tests:
WasteByWeightTest in `tests/test_waste_catalog.py`.

## Systems

Was each system done by its deadline (Tim, Dec 9 2026: "for the sake of
systems completion tracking, to track waste logging, the two deadlines will
be 2pm and 10:30pm (on weekdays) and 11:30pm (on weekends)";
`systems_api.py`, `static/js/systems.js`, `static/css/systems.css`, prefix
`sy`). Scoreboards → Systems, Team Leads and up (`lead` in `BOARDS`,
`syShown`; the build's assumption). Waste logging is the first system: each
open day, Front and Kitchen each, logged by lunch (2:00 PM) and by close
(10:30 PM, 11:30 PM on the late nights, Friday and Saturday: the nights the
store closes at 11; the build's reading of "weekends" until Tim confirms),
from the waste log's own times, nothing typed: on time, late (the first
entry within two hours after, `LATE_MIN`; the close window then starts 30
minutes after that entry, so one late log isn't both) or missed. Entries
before 4 AM belong to the night before. "Nothing to log" on the Waste page
(from 90 minutes before a deadline) counts for a window where nothing was
wasted. Week / Month / Quarter, the share on time, each window a row, the
days as a grid (tap a time for who), the misses and late ones, and the
deadlines, which directors change on the board (`config` event). The Waste
page carries one line for its side (`syWasteLine`: the next deadline, red
inside the last hour or past it, then logged), never a pop-up; the kitchen's
side carries Spanish. Events under `systems/events/<id>` in Firebase, one
record each, never a saved-state section; the waste entries are read only.
A later system (zone resets, food safety, PEAs a day) is another row in
`SYSTEMS`. Tests: `tests/test_systems.py`.

Systems completion (Tim, Dec 14 2026: "end the year at a 90% systems
completion ... one of our KPIs that we look at a lot"; he took the
recommended definition): the number on top of Scoreboards → Systems. Three
systems for now: waste logged by its deadlines, timers reset on time, zone
resets done by their hand-off (every item of a zone ticked by the end of
its hand-off's hour, `HANDOFF_ENDS`, Close by the close deadline; 45 a
day). Leadership transition lists are left out until Tim defines them.
Each is on time over what came due, late counts as not done, and the
number is the plain average of the three (equal weight, never pooled by
count). By month (this one so far, a tapped month), the year so far beside
it, the months as bars against the goal. The goal is 90% to start, and
directors and the manager PIN change it on the board (Tim, Dec 15 2026: "Yes
directors should be able to change the goal"; "Change the goal" under the
systems, a whole percent 1 to 100, a `goal` event, `goal_of`; never under
View as). It counts for every month shown, past ones too, and the colours
go by it (`syToneTo`: green at the goal, amber within 15 points). Each finished open day is one record
kept for good under `systems/daily/<store>/<date>` (`STORE_KEY`, so a
second store's days sit beside), written beside the lists upkeep and
worked out again while its sources are held (`daily_plan`: the waste log's
90 days, zone ticks' 14); a part the hub can no longer tell keeps what was
written. Read once and kept in memory (`Daily`). Tests: Completion in
`tests/test_systems.py`.

## Timers

The Timers page under Lists (OE on the full site) is the counter tablet's
recurring task timers (`timers_api.py`, `static/js/timers.js`,
`static/css/timers.css`; Tim, Oct 28 2026). Each timer has an interval and
a grace; a cycle starts at the last reset (or at opening) and is on time,
late (inside the grace) or missed. The server writes a miss itself when the
grace runs out, and works out who gets the credit from Set Ups when the cycle
came due: the Lead Captain of the FOH daypart on the floor, or whoever they
handed the timer to (a handoff holds until a different Lead Captain takes
the floor, or it's taken back). Timers rest outside store hours and on closed
days; a timer nobody has ever reset hasn't started. One tap pauses (a tap on a
paused timer resumes it), a quick double tap resets, one that is over its
time (overdue or a miss) resets on one tap (Tim, Dec 25 2026: "One tap should
pause it or reset it if it's over time"; a second tap within `SETTLE_MS` is let
go), press and hold opens the
sheet (who did it, handoff, a pause for 15 / 30 / 60 min); Tim's call, Oct 28
2026. A tap pause lasts until it's tapped again or the store closes. Paused
time moves the cycle later by as much, and a cycle that's already a miss
can't be paused (the rule lives in `cycle` in both
timers_api.py and timers.js; tests/test_timers.py runs both). A tap shows at
once (Tim, Dec 24 2026: timers and breaks "both lag quite a bit"): steps are
laid over the server's last answer (`S.ops`, `standing`) and sent one at a
time in order; one the server refuses goes back. Breaks on the Set Ups
roster do the same (`breakSave`): draw first, the save runs behind, with a
quick motion on the tap alone (Tim, Dec 25 2026: "now basically
instantaneous"; he combined two mock-ups, Grow and Ring; `breakMotionPlay`):
the button opens into the timer as a `.hub-ring` of the break left sweeps
full, Done closes it into the green pill, the rows below slide. Events live under
`timers/events/<id>` in Firebase, one record each, never a saved-state
section, so it never touches `/api/state/sync`. Who opens it (Tim, Dec 14
2026: "restrict team members access to timers ... iPads that are
designated for specific use need access to it, as well as team leads and
up"): Team Leads and up and the shared store devices (Manage → Team and
sign-in → Shared store devices), never a Team Member's or Trainer's own
phone or a device nobody made a store device (`siTimersOpen` in
sign-in.js, which Hub, search, the Lists pills, the address and Home's
timer lines follow; server `_timers_open` refuses both `/api/timers`
calls). Someone signing in on a store device keeps it. On the page anyone
can reset (a store device with nobody signed in names who did it); Team
Leads and up hand off and change the timers. FOH only, so English only. `FOH_DAYPARTS` in timers_api.py must
match `fohDayparts` in zone-reset.js (tests/test_timers.py checks).

## Kitchen pages

Food Safety and the Prep Board by side (Tim, Dec 17 2026: "not relevant to
them and is unnecessary clutter, but i don't want to remove those things
from our BOH team members pages"; he picked "the hub decides by side, with
exceptions"): Team Leads and up, a manager session, the shared store devices
and a device nobody signed in on (the kitchen iPad) always have them; a Team
Member or Trainer has them unless the rosters the phone holds say they work
the front (`pfSideOf`, most of their shifts), and someone the rosters don't
know yet keeps them (`siKitchenPagesShown` in sign-in.js, which `can()`,
Hub, search, go-tos, the sidebar, the Lists pills and the address follow).
Each Team Member's and Trainer's row on Manage → Team and sign-in has "Food
Safety and Prep Board": Automatic, Always or Never (`kitchenPages`, a
manager-only key in the manager section, by name; `tlKitchenHtml`). A look,
not a lock: the pages hold nothing private and the server doesn't refuse
them. Reads siIdentity, so View as shows the person's own. Tests:
`tests/test_kitchen_pages.py`.

## Huddle

The Huddle page under Lists (OE on the full site) is the huddle for each
daypart and the store's focus for the month and the week (`huddle_api.py`,
`static/js/huddle.js`, `static/css/huddle.css`; Tim, Nov 18 2026). Team
Leads and up, enforced by the server; directors set the focuses.

Made simpler Dec 2026 (Tim: "re-work this functionality and making it
simpler and more of a value add"; mock-up in project memory,
`huddle-rework`): a huddle is said out loud to the team, so the page writes
it for the leader and asks for little. The day is a strip of its dayparts
(Close it / Not set / Set / Closed / when it opens), the one that's up open
under it: the focus as a navy banner, then "Say to the team", written by
the server from what the hub already holds (`brief` on each daypart): the
last note for the next leader (an earlier daypart today; the day's first
daypart also hears the days before, `handoff_note`), who is new on this
daypart (60 days, name and day number) and whose birthday or work
anniversary it is (name and kind only, never a year or an age; both from
Profiles through app.py `_huddle_extras`, matched to the daypart's Set Ups
names by the one spelling rule, `on_shift`), and how this daypart went on
the last open day (productivity, timers, zones finished; `last_time`).
Before the shift, a sheet: the ONE priority (a quick pick or another), a
number to hit if there is one, who you'll coach (new hires first, never
yourself) and a PEA on them. After it, a sheet: the shift's numbers, did
the priority land (hit / partly / missed), who won the shift, one line for
the next leader. The priority is the huddle's one goal (`kind:
'priority'`), so the post-huddle, the week, the Scoreboard's lead measure,
badges, Trials and Home's lines count it as they counted goals; a huddle
written on the old Pre-Shift Card (a purpose, three goals) still shows and
closes goal by goal, and the server still takes that shape. The shift's
numbers are folded under the card. Directors' Week is one screen: closed
and priorities hit, the grid, the latest five who won a shift, the leaders.

One huddle per day and daypart
on the four Know the Numbers dayparts (`DAYPARTS` in huddle_api.py must match
`numbersDayparts` in know-numbers.js; tests/test_huddle.py checks); the Lead
Captain and the names offered come from Set Ups. The huddle opens 30
minutes before the daypart (`PRE_OPENS_MIN`), closing it once it has started,
and both only on their own day. The rules live on the server only: the page
draws what `/api/huddle/state` sends. Events live under
`huddle/events/<id>` in Firebase, one record each (a save again is a new
record; the latest stands), never a saved-state section, so it never touches
`/api/state/sync`. The shift's numbers are added up by the server from what
the hub already records (`shift_numbers`), never retyped: per daypart,
productivity against its goal, the task timers that came due in it, FOH
waste logged and food safety walkthroughs finished; per zone, the Zone
Resets of the handoffs its Lead Captains own (`HANDOFFS` and `ZONE_ITEMS`
must match zone-reset.js and state-and-utils.js; the tests check). Never
show a per-zone split of a number the hub records per daypart. A copy is
kept on the post-huddle event as it stood at closing, used where the hub
has since cleared its own record. It only reads the saved state.

Front of house and the kitchen each have their own huddles (FOH / Kitchen at
the top, remembered on the device; Tim, Nov 21 2026). FOH stays English
only. On the kitchen's side every phrase carries its Spanish from the
glossary's Huddle section through `L` / `es` / `P` in huddle.js, including
the quick picks and what the server says when it refuses a save (keyed by
their own English); tests/test_huddle.py fails if one is missing. The
kitchen has no Lead Captain, its own quick picks (`PICKS['boh']`, the
build's until Tim names them) and its own waste; the task timers and Zone
Resets are front of house's, so its huddle carries neither. The directors'
week is English and per side.

Tim confirmed (Nov 21 2026): four dayparts "for now"; which handoff counts
for which huddle; the pre-huddle opens 30 minutes before; leaders only, with
nothing on team members' Right Now cards; any Team Lead or director can
close another's huddle; each side's card shows its own waste; the week is
directors only. Tests: `tests/test_huddle.py`.

## The Calendar

The marketing calendar, `/calendar`, its tab named Marketing (Tim, Dec 24
2026: "Call it marketing instead of store though"; Talent and Meetings
become tabs beside it) (Tim, Dec 23 2026: "I want to it be really
high quality and elite"; four rounds of mock-ups, project files,
`uniform-look/calendar/`; `static/js/calendar-page.js`, prefix `cal`,
`static/css/calendar.css`; the events and Manage → Calendar stay in
events.js). It answers "What is happening next?". Bold color tiles by kind
of event ("I liked the colors on the previous picture, more and engaging and
stimulating. Perhaps we quiet it down in the future"): the calendar's own
colors (`EVENT_KINDS`), as Directors' Week has its own; every event by its
name on its day, never dots ("I'd like to one glance see what events take
place on each day"). A phone opens on what's on now, this week day by day,
then only the days with something; a round button swaps to the month, Monday
to Saturday unless a Sunday has an event. A computer or an iPad on its side
has the month with the picked day beside it as a poster. A run over 14 days
is one line over the month.

What shows is each person's own choice ("make a way for people to make
persisting decisions on what shows up on their calendar"): the color key,
small dots and words, is the switch. Team Members through Team Leads (and a
device nobody signed in on) start with In-store and Drive-thru
(`CAL_TEAM_KINDS`), directors and the Admin Team with everything; Heads-ups
(No School, a holiday) always show (the build's pick). Only what differs from
that start is kept, on the phone first, then `/api/me/calendar`, one record a
person under `calendarPrefs/<Pass id>` in Firebase, never a saved-state
section; under View as it is that person's, a look only. The Calendar page
alone goes by it: Set Ups, Home and Know the Numbers read `eventsOn` as
before. English only. Tests: `tests/test_calendar_page.py`,
`tests/test_events.py`.

## Talent and Meetings on the Calendar

Two more tabs on the one Calendar page (Tim, Dec 23 2026: "we probably want
to build a talent calendar and Meeting Calendar as well. These have been a
long sought after resource"; of three mock-ups he picked A, "One Calendar, a
tab for each"; project files, `talent-meeting-calendars/`): Marketing,
Talent, Meetings, Directors' Week, each person only the tabs meant for them
(`calendar_api.py`, app.py `/api/calendars` and `_calendar_known`,
`static/js/calendar-tabs.js`, prefix `ct`, `static/css/calendar-tabs.css`;
drawn with the Calendar's `cal-` and Talent's `tc-` pieces; addresses
`/calendar#talent`, `/calendar#meetings`). It answers "What is happening
next?". A phone opens on what's on now or next with what it needs, then the
days, later months behind one button; a computer has the month with the
picked day beside it. The color key is the switch, each person's own, kept
beside the Marketing one's (`talent_…`, `meet_…` ids in `/api/me/calendar`).

Talent is for whoever keeps talent (`_growth_keeper`). Its repeating dates
are the store's own talent schedule (`RHYTHM`, from January 4 2027; Week 1 is
the week of the month's first Monday), each saying who it is for by itself:
the 30, 90 and 180 day sessions list who is nearest that day by first shift
(`sessions_for`), and booked trial and certification evaluations and the
month's PEA deadline come from Trials and `cert_watch`. Never your own.
Meetings are sent only to the people in them (`mine`: a role, a name, or
leading it), decided on the server, never hidden on the page; directors, the
manager PIN and the Admin Team see and add them all. No tab with nothing on
it for someone who can't add. A date changes for that one date or from it on
(`one`, `change`, `end`), so what already happened stays as it was.

Events under `secure/calendars/events/<id>`, never a saved-state section.
View as is a look only. Not on Home or Needs you. English only. The build's
picks until Tim changes them: trainers see the Trainer Meeting only once
someone who keeps talent taps "It's right" on the schedule (`settled`); no
other meeting is seeded, since the store's list of them hasn't been given.
Tests: `tests/test_calendar_tabs.py`.

## Directors' Week

Directors' Week sits on the Calendar tab beside the store's calendar
(`week_api.py`, `static/js/week.js`, `static/css/week.css`; Tim, Nov 18
2026): the team sees how a director plans to spend the week and asks for
their time. The week is mirrored from one Google calendar the director
shares with the hub's service account (the Firebase one; its address is shown
on the director's settings card) with "Make changes to events"; nobody plans
in the hub, no phone talks to Google, and a director who hasn't connected has
no page. Never a primary calendar: only an ID ending
`@group.calendar.google.com` connects. A block's type is told by its title,
else its Google colour (`BLOCK_TYPES`): Open door is bookable in 30-minute
slots; every other type shows by its type's name, never the event's own
title, and can't be booked; an event of no type is "Busy".
The week is a calendar grid, and its blocks wear Google Calendar's colours
(Tim, Nov 21 2026: the one exception to "one meaning a colour"), for the
team as for the director.
Requests (`REQUEST_TYPES`, data so a type can be added) wait for the
director: Open door time, a PEA on me, staffing support, need to talk.
Booking closes at midnight (tomorrow is the first day; a same-shift gap is a
call or text, said on the page), one person a slot unless the block's title
says "group", and a taken slot shows "Booked" with no name. Accepting a slot
writes it onto the director's Google calendar; a PEA or staffing request is
only marked accepted. Requests are folded from events under
`week/events/<id>`, one record each; which calendar each director shares and
the switch are under `secure/week`, so it never touches `/api/state/sync`.
Nothing shows to the team until a director turns it on (Tim's call). A
director is told by a row on Right Now and a badge on the tab; there is no
email yet. English only. Tests: `tests/test_week.py`.

## PEA scores in Set Ups

A Team Lead placing someone sees that person's PEA score at the position (the
picker's dot and "Crushing It · 2.90", the person sheet; Tim, Nov 22 2026).
The ratings stay private: the saved `pea` section still goes to manager
sessions only. A lead's phone asks `/api/setups/pea` for a cut-down copy
(`pea_mine.lead_view`: no raters, nobody whose latest Levelset role is a
leader's) and keeps it in memory only (`peaLead` in pea-ratings.js), never in
`peaRatings`, so it can't be saved back or left on the phone. Anything Set Ups
reads goes through `peaShown()` / `peaAliasesShown()`, not `peaRatings`
directly. A Trainer's phone gets the same copy since Dec 24 2026 (who could
cover a spot, above). Tests: `tests/test_lead_pea.py`.

The saved ratings (`peaRatings`) always save whole, never change by change
(`STATE_WHOLE_KEYS` in state-patch.js, `WHOLE_KEYS` in state_patch.py; Nov 24
2026): each row points at its person, rater, role and position by their place
in the lists beside it, and merging two phones' item-by-item changes left rows
pointing at the wrong people. A list that points into another by position goes
on those keys too. A whole copy never wipes ratings another device saved since the page last heard (Dec 14 2026: Manage → Uploads kept offering "Found in the backup, missing now" because a second director device, open since before a restore, synced Levelset and saved its older copy over the restored ratings): the page sends what it took out itself (`gone`, `stateWholeGone` in state-patch.js; 'all' for Clear all) and the server keeps every other rating it holds (`merge_whole_pea` in state_patch.py) and sends the section back. The backup check counts a rating as saved the way a sync does (`peaLooseKey`) and skips ones older than the year kept. Tests: `tests/test_pea_whole_save.py`.

## PEAs

The live PEA scoreboard has its own page (named PEAs since Dec 4 2026; it was PEA Scores) (`/pea`, Hub → Talent, a tab after
Schedule on a computer; Tim, Dec 1 2026: "i want my leaders accessing this
information more"), for Trainers and up and a manager PIN (Tim, Dec 13 2026,
from View as a Team Member: "I want to restrict this information for trainer
and above"; it was everyone signed in from Dec 2), never a Team Member, a
new hire or a signed-out or store device: `pscShown` is `siTrainerOrUp`
(sign-in.js), which Hub, its go-tos and search, the computer's menus
(`can()`, `pea-off`) and the address (navigation.js) follow; server
`_trainer_or_up` refuses `/api/pea/board` before Levelset is asked. A Team
Member's own scores stay theirs (Home's Your PEA, their profile). The server reads
Levelset's share link when the page asks (`pea_board.py`, app.py
`/api/pea/board`, kept in memory 90 seconds, then sent at once while it is read
again in the background, so only a server with no answer waits on Levelset
(Tim, Dec 15 2026: pages slow "each and every open"; `_pea_board_ratings`);
never saved, never the saved
`pea` section). Everyone sees every score, leaders' included (Tim's call);
the hub's board names no rater or note. Levelset's own board (raters and notes
included; Tim, Dec 2 2026: "Thats fine") is the first thing on the page,
open from the start, with the hub's own board under it (Tim, Dec 3 2026);
it has its own slot so a tap below never reloads it, and Hide folds it,
its link sent by the server (`levelsetUrl`) and never in the page's source;
it moved here from Scoreboard → TX, which now only points to this page. Front / Kitchen /
Leaders & 3H, People, Positions or Compare; the kitchen's side carries
Spanish from the glossary. Compare (Tim, Dec 3 2026: "selecting certain
positions, analyzing PEA data"; he picked rank and trend): tap positions
(remembered per side on the device, `cfaBudaPeaPicks`), see each one's
average PEA by week over 13 weeks (`trend` on each position from
`pea_board.board`, every rating that week, not the latest four) with the
Crushing It line, and everyone rated on them ranked (rated on every picked
position first, then by the average of their scores there). A Team Lead's and a director's Right Now card has one line
(`pscHomeRow`) that opens it: PEAs given per day this month (Tim, Dec 3
2026: "PEAs completed per day will be our metric"; it replaced the share
Crushing It, which stays on the page), every PEA dated this month over the
days the store has been open this month, today included, closed Sundays
(`pea_board.board` 'month'). Beside it, "New hires on today" (`nhHomeRow` in
new-hires.js; Tim, Dec 2 2026): everyone on today's schedule in their first
60 days (`recent` from `/api/setups/newhires`; Day 1 their first shift, the same window as the "New" tag since Dec 17 2026) or
tagged In training, with their day number; it opens New Hires for those who
can, today's Set Ups otherwise. `POSITION_GROUPS` must match
`PEA_POSITION_GROUPS` in pea-ratings.js. The `pb` prefix is the Prep Board's;
this page's is `psc`.

The PEA scores board in place of Levelset's embed (Tim, Dec 19 2026: "more
of a replica of the Levelset embedded resource where its a easily navigable
platform for seeing PEA scores and notes"; Dec 23: "Build it as mocked up",
the v3 mock-up, project files `pea-team/board3.html`; `pea_scores.py`,
app.py `/api/pea/scores`, `static/js/pea-scores-board.js`, prefix `psb`,
`static/css/pea-scores-board.css`): the first thing on Scores, one bordered
board with "Open in Levelset ↗" (the embed is kept behind
`PSC_LEVELSET_EMBED` in pea-board.js; `true` brings it back). People (a
person a row, a position a column), Position (its people with the latest 4
as ticks, the five steps, the score, the PEAs in the period, a Team average)
and Leaders (Team Leads and up, as Raters: the average each leader gives at
each position in 90 days, their last 10 given; a director's PEAs given show
to directors only, never the manager PIN). Front / Kitchen; 90 days / This
month changes only the counts, never a score; a score is the latest 4 at a
position, a solid cell in its tier's colour, "No PEAs yet" grey, never a low
score. A computer's row opens under itself (date, position, who rated, the
five steps, the overall, the note); a phone has eight short columns (Team
Lead and Trainer on the person's sheet) and a tap opens a sheet: their
scores as tiles and their PEAs, or at a position the score on navy, the
steps (the weakest marked) and the PEAs there. The PEAs and notes are
`/api/pea/history`'s, My PEAs' rule. Trainers and up (`_trainer_or_up`),
only the team today (`_pea_on_team`), View as reads as the person; nothing
kept. English only. Tests: `tests/test_pea_scores.py`.

Insights in place of the hub's own board (Tim, Dec 4 2026: "get rid of the
pea viewer at the bottom of the PEAs page. Just keep the embedded
functionality ... replace it with just a way to gain insights on PEA
completions and scores, what is the story the scores are telling us"). Under
Levelset's board: All / Front / Kitchen (`cfaBudaPeaScope`), a navy banner
with the three things to know (two that need someone at most, then what is
going well), then Completions (pace a day against last month, who got one in
30 days, where, when by daypart and day, who gives them) and Scores
(Crushing It now against 30 days ago, positions moving, the step that holds
each position back, tier moves, rater calibration): a sentence a card, a
small chart, a line of evidence. The server writes it (`pea_insights.py`,
`insights` on `/api/pea/board`, nothing stored). Names follow Team and
Raters: everyone signed in reads counts and positions, nobody named; Team
Leads and up also who is waiting, who moved a tier, who gives the PEAs, and
Rater calibration (Tim, Dec 4 2026: "We want to rate very similarly to each
other ... one-to-one tracking ... stricter than average or more generous";
"potentially only seen by team leads and directors"; anyone who gives a
PEA): each rater from stricter to more generous, measured against others
rating the same person on the same position within two weeks (`PAIR_DAYS`,
three such at least, `PAIR_N`), else against everyone's average on the same
positions, 8 PEAs at least in 90 days; a tap opens them one to one against
each other rater (symmetric: A against B is minus B against A), and the
pairs furthest apart are listed. Self-ratings never count.
Shorter by choice (Tim, Dec 5 2026: "its a lot of information so we might
want a way to minimize it per the preference of whoever is using it"):
Overview / Completions / Scores / Who rates (`givers` and `calibration`,
Team Leads and up; not "Raters", the board at the top) under All / Front /
Kitchen. Overview is the banner and every card's sentence by tab, a tap
opening that card in its tab; a tab with a card that needs someone has a
red dot. Each card folds to its label and sentence, Open all / Fold all per
tab, and the tab and the cards someone opened are kept on the device
(`cfaBudaPeaInsTab`, `cfaBudaPeaInsOpen`); everything starts folded on
Overview.
The old board (sides, tiers, People / Positions / Compare, the kitchen's
Spanish) is kept in pea-board.js behind `PSC_BOARD_SHOWN`; `true` brings it
back. Insights are English only for now. Home's line still reads `month`.
Tests: `tests/test_pea_insights.py`.

A position's score is the average of the person's latest 4 PEAs there,
as Levelset's own "Last 4 avg" (Tim, Dec 19 2026: it was 5, and the hub
and Levelset showed two numbers for one person): `PEA_RECENT_RATINGS` in
pea-ratings.js, `pea_mine.RECENT` and `PEA_RECENT_RATINGS_RN` in
right-now.js say the same (tests/test_my_pea.py checks).

Only the team today (Tim, Dec 7 2026: Levelset and PEAs listed people "that
have long since left"; "We can pair it from our profile list, that should
be an exhaustive list"): a Levelset name is listed only when it pairs with
someone on Profiles' list, the clock-in PIN list and the Directors
(`peaListed` / `peaOnTeam` in pea-ratings.js, `pea_mine.on_team` for
Insights; a name linked by hand pairs with that name only, any other with
every name the matcher fits, so a name that could be two people keeps
both). Manage → Levelset's strength map and name matching, the All-Green
fallback, Team, Raters and Insights' people cards (who is waiting,
positions, scores, who moved, who gives them, calibration) follow it;
the PEAs given (pace, when, Home's PEAs a day) still count every PEA. No PIN
list read, nobody hidden. The names hidden fold away at the foot of Name
matching, each with "On the team as…" to link it. Ratings are never
deleted. Levelset's own embedded board is Levelset's. Tests:
`tests/test_pea_active_team.py`.

Team and Raters (Tim, Dec 4 2026: he loved them "to track upward and
downward progression of our people and also how well leaders and trainers
are doing with their submissions"; team-pea.js, `tp`) moved here from
Directors → People, which is the leaders alone now and links to them. Scores
/ Team / Raters at the top of the page, for Team Leads and up (`pscTeamShown`,
`siLeadOrUp`; Tim's pick); Levelset's board is hidden, never reloaded, under
the other two. They read the hub's synced ratings, not the live board. A
manager session has them in the saved `pea` section; a Team Lead's phone asks
`/api/pea/team` (`pea_mine.team_view`: ratings with raters, no notes) and
keeps it in memory (`tpLead`), drawn through `tpUsing` / `peaOverride`, never
in `peaRatings`; Set Ups' cut-down lead copy is untouched. Team Leads read
only: no notes (teamNotes and Levelset's notes stay with directors). Team has
Moving up / Slipping / Due a PEA (`tpMoveOf`). Raters by role (Tim, Dec 19 2026: "a team lead, trainers and directors
filters, directors only being visible to directors"): All / Team Leads /
Trainers chips over the board, and Directors for a director alone
(`tpRaterFilter`, `tpSeesDirectors` from `siIdentity`, so View as
follows); a filter ranks that role alone. Directors' PEAs (their section,
their count, Compare and the copy) show to directors only.
Tests: `tests/test_pea_board.py`,
`tests/test_team_pea.py`, `tests/test_directors_nav.py`.

Notes (Tim, Dec 13 2026: the PEA's "deep dive" was posted again on the chat
after the PEA, "a double submission"; he picked writing it in Levelset's
notes box, one submission): a view of the PEAs page beside Scores (and
Team and Raters for Team Leads and up), for Trainers and up
(`pscNotesShown`, `pnShown` in `static/js/pea-notes.js`, prefix `pn`):
the PEAs with a note from the last 14 days, newest first, each a row
(person, score, position, who rated, the note's start); a tap opens the
five steps (the weakest in red) and the note as written. Server:
`/api/pea/notes/latest` (`pea_notes.py`, imported as `pea_feed` since app.py
has a `pea_notes` route) with My PEAs' rule (`_pea_reads_notes`,
`PEA_NOTE_ROLES`): never the notes about the reader, only people on the
team today. Nothing new is kept: Levelset's live read and the saved
`levelsetNotes`. Under View as it reads as the person. Tests:
`tests/test_pea_notes.py`.

Compare raters (Tim, Dec 11 2026: "analyze who completes how many PEAs ...
select and view specific people when analyzing specific raters"; he took the
suggestion as written): a button on the Rater leaderboard opens a screen of
its own (`tpCmp`, `tpCmpHtml` in team-pea.js, "Compare raters" in
theme-cfa.css). This week (Monday on) / This month / This quarter / Custom
(From and To, the device's date picker, either way round), then every rater
on the team who gave a PEA in it, most first, as rows to tick; each one
ticked gets a card side by side (two or three across from 760px): PEAs,
people, positions, average given, then whom they rated (`tpGiven`: each
person, how many and on which positions, a tap opens them; people who have
left fold into one line, still counted) and their positions. A rater's own
page carries the same breakdown for the quarter. Self-ratings never count.
Nothing is kept: the picks and period live in memory; Copy copies the
screen. Same ratings and same people as Raters (Team Leads read only).
Tests: Compare in `tests/test_team_pea.py`.

## My PEAs

Every rating of one person on their profile's PEAs and training tab (Tim, Dec 13
2026: "Do we have functionality for team members to deep dive on all their
own personal PEAs"; `static/js/pea-history.js`, prefix `ph`,
`static/css/pea-history.css`, app.py `/api/pea/history`,
`pea_mine.history_for`): newest first with the date, position, overall and
who gave it (Tim: "Yes see who rated them"), position chips, a tap for the
five steps under Levelset's step names with the weakest marked, a
position's trend, and a small trend on each PEA by position row. The
rater's note (Tim: "no on team members viewing notes, but fellow trainers
should be able to read notes submitted"): Trainers and up
(`PEA_NOTE_ROLES`, `_pea_reads_notes`) on someone else's ratings, never on
your own; a Trainer finds a teammate from their own card (the server sends
`people` to a Trainer only); Team Leads and up open anyone's profile. Under
View as it answers as the person viewed (`vaUrl`, `_seen_me`). Read from
the saved ratings plus Levelset's live read (kept 90 s, its notes kept in
memory and never sent with the board); the saved `levelsetNotes` at most
every 15 minutes (`PEA_NOTES_FRESH`), and only for a reader. A note is
drawn as paragraphs and folds past `PH_NOTE_FOLD`, so a longer write-up
fits. Nothing kept on the phone. English, with the kitchen's Spanish on a
kitchen team member's own card. Tests: `tests/test_pea_history.py`.

## Admin

The Admin Team's tools in one place (Tim, Dec 12 2026: Points "will be an
exclusively admin tool ... we will probably just want to create an admin
page for stuff like this and relocate it there"; he approved the mock-up):
`/admin`, the eighth category in `CATS` (`admin`: Admin, Points, Onboarding and Change Fund), drawn
like Talent (`renderAdmin` in bottom-nav.js), rows from `ADMIN`, each shown
by its own page's rule (Points with its To do count, Onboarding with who waits, Add a team member,
the PIN report for the owner, the Forms inbox, Hospitality Supplies,
Approved Vendors, Celebrate's Coming up). It shows only to someone who can
open a row. A new admin tool is a row in `ADMIN`, not a Home card.

## Change fund

The change fund's order moved to Admin (Tim, Dec 14 2026: "simplify the
team lead facing one and move the ordering piece to the admin tab"):
Admin → Change Fund (`/admin/change-fund`, a manager session: directors,
the manager PIN, the Admin Team) holds the change order for the bank as it
was (safe-order.js `renderSafeOrder`, its build-tos, Copy order, Mark as
ordered). The Safe Count keeps one row for Team Leads and up
(`renderSafeOrderStatus`): the order on its way as one line of what's
coming with It arrived (one that arrived shows two days), and a small
"Short on change? Ask for an emergency order" (change-fund.js, prefix
`chf`; `change_fund_api.py`): what's short as chips, a line of note, one
ask at a time (a second leader sees the first's), Take it back for the one
who asked. Waiting is amber on the leaders' card; for those who order it
is red on Needs you (`chfNeedsYou`, never Home) and on top of Change Fund,
where Mark as ordered answers it (`chfAnswerOpen`) or "Handled another
way" takes a line the leader sees. Events under `changeFund/events/<id>`
in Firebase, never a saved-state section. The log is a row a count, a tap
for its bills and coin. Counted by starts as whoever is signed in by name, free
to change (`scSuggestCountedBy`; Tim, Dec 23 2026); Witnessed by stays
blank. One screen on a phone (Tim, Dec 23 2026: "Can we condense the info on
this screen? I don't like how much scrolling we always have to do"; of three
mock-ups he picked A; project files, `safe-count-short/`;
`static/css/safe-count.css`, prefix `scf`): before a count is picked, which
count, the last three counts (the rest a tap away) and the ask; while
counting on a phone, the form alone down to Submit with no scrolling: the
four counts as one slim row, coin four across, bills three across, the tills
said beside the total, the note behind "+ Add a note". A bigger screen keeps
the log under the form. The change fund is one row under the four counts, only while an
order is on its way (or came in the last two days) or was asked for: the day,
what's coming and It arrived, a tap on the words for who ordered it
(`soRowHtml`, `.chf-row`; Tim, Dec 24 2026: the card "takes up most of the
screen"; he picked the row under the counts over on top). The way to ask is always one quiet line at the foot. English
only. Tests: `tests/test_change_fund.py`, `tests/test_safe_order.py`,
`tests/test_safe_counted_by.py`, `tests/test_safe_count_one_screen.py`.

## Accountability Points

The Admin Team on Google (Dec 18 2026: the Admin Team asked to edit Points
"like the artifact" and could only look): a store-domain Google sign-in was
always a director, and directors only read Points. A Google sign-in whose
name is an Admin Team member's on the PIN list now signs in as the Admin
Team under the PIN list's name (`_admin_team_name` in app.py; never the
owner, never someone the Directors list names), and the owner can list a
Google account as Director or Admin Team (Team and sign-in → Accounts,
`GOOGLE_ROLES`). Tests: GoogleSignInTest in `tests/test_accounts.py`.
View as the Admin Team (Tim, Dec 19 2026: "I as the website architect need
to see what admin is seeing"): Points is drawn as the Admin Team sees it,
every button there (`ptViewingAdmin`, `ptLooksAdmin` for drawing), and a
tap on anything that writes says "View as: a look only. Nothing changes."
(`ptLookOnly`, `PT_WRITES`); `ptIsAdmin` still decides what saves.

Admin → Points (`/admin/points`; it was Directors → Points until Dec 12
2026, and an old link there opens it). The Admin Team by name and the
owner's Google sign-in keep it (`ptIsAdmin`); a director by name reads it
(`ptCanSee`, "… signed in as a director, so you can look. The Admin Team keeps Points.", `ptReadOnlyWhy`; Tim, Dec 13
2026: "Directors should keep read-only access"). History brought in from
the artifact's export is handled (Tim, the same night): an imported event
needs no message, and a step its points alone reached (`ptImportedTotal`)
needs no talk or memo; the ladder says "Handled before the import". Simpler (Tim: "i still feel like
its complex and hard to use"): two tabs, To do (one row a person with their
next step in words: a note to read, a call to make, a leader to put on a
talk, a memo once the talk is done, the message) and Everyone (search,
Left the team folded, How points work); a person's page is their steps in
order, then History folded (remove, put back, the ladder, Download
history) and Take points off; Add points by hand, Memos, Punch reports and
Settings are links at the foot. The team's side (`points_api.py`,
`static/js/my-points.js`, prefix `mpt`): "Your points" in the Me menu
(`/api/me/points`: their own confirmed events this quarter, scored by the
same engine, never a call still to make, a memo or anyone else's), each
event with a quiet "Add a note" (Tim: "less defensive and combative ...
a way to communicate something to the admin person"; no reason picker, the
points never change by it), the Admin Team's reply under it; "Conversations
you owe" for a leader put on a step, with "It's done". Notes, replies and
"talk is done" are events under `points/notes/<id>`, never a saved-state
section. The kitchen's carry Spanish. Tests: `tests/test_points_api.py`.

Before Dec 12 2026, Directors → Points (manager sessions; `points.js`, rules in
`points-engine.js`, the engine of Tim's "Buda Accountability Points"
artifact, kept the same line for line: never add a rule there). Its look
was redone on Dec 8 2026 (Tim: the tracker felt "low tech"; `points.css`,
prefix `acp`, drawn with Trials' `tr-` pieces): the Board is a banner of
what waits on a leader, people as rows with initials and their place on
the ladder as a track, then the ladder as a path; a person is a banner
with their total, the events as a timeline and their steps; the Inbox's
calls are rows of choices with their points, messages have an EN / ES
switch, and the conversations owed are grouped by person with a leader
picked from a list of names, never a drop down. Removing points (Tim, Dec
8 2026: "an ability to remove points if you have admin permissions"):
`ptIsAdmin`, a director signed in by name, the owner's Google sign-in or
the Admin Team, never the shared manager PIN or View as. Remove asks why
and keeps the event, marked removed with who, when, why and the points it
had, with Put back (a `log` on the event); Take points off adds an
`adjust` event of its own with a reason. Both show what changes first
(the new total, the steps no longer owed, a closed step's memo kept), and
a removal someone was already told about goes in their next message as
"Taken off your record" (`ptFixes`). The page enforces who; the points
section is still saved by any manager session. More was brought up to the same look the
same day (Tim, from his iPad: the PIP memo's date boxes ran into each
other, "Audit everything in this tool"): every date is an `acp-date` box
(`ptDateHtml`: the device's picker see-through over words that say the
day, "None set" when empty, Clear on the optional ones), names are rows or
chips to tap (`ptOptsHtml`; the memo's leader, Add points' who through
"Find a team member" that redraws only its list), the memo's
acknowledgment and Add points' "what happened" are `acp-choice` buttons
with their points, the roster is rows with switches and EN / ES, and
Upload, Test run and Quarter close are cards like the rest. No native drop
down, datalist or radio anywhere on the page. The Inbox draws calls and
messages ten at a time (`PT_PAGE`, Show more). People who left come off
the Board and the Inbox (Tim, Dec 8 2026: people taken off the PIN list,
"like McKenzie and Nathan", were still there; he picked "Hide them, keep
records"): on the team is on the clock-in PIN list or the Directors, not
logged as left, not Active off in Settings (`ptOnTeam`; a report's "Last,
First (Nick)" is read with and without the nickname, matched by `rnSame`;
nobody hidden until the PIN list is in). The rest fold under "Left the
team" on the Board, every record kept; "Still on the team"
(`pointsTeam[tm].onTeam`) brings back someone the names didn't pair. Since
Dec 23 2026 (Tim: McKenzie "is still in our points system") someone who left
also folds away on Settings' roster, has their memos filed under Left the
team on Memos ("filed in some hidden way"), carries nothing into the next quarter,
leaves no note waiting and isn't offered on Add points; a PIN list that came
back empty is asked for again a minute later (`peaTeamNames`).
Tests: `tests/test_points.py`.

## View as

Directors and the Admin Team can see the hub as each level sees it
(`static/js/view-as.js`, app.py `_view_as_tier`; Tim, Nov 23 2026: "I need
to know what everyone at every level is seeing"; his alone until Dec 8 2026:
"Can we give all directors, executives, admin and operator the View As
option?"). Who: the owner's Google sign-in (the operator), any director
signed in by name (PIN or Google; executives sign in as directors, there is
no executive role), and the Admin Team. Not the shared manager PIN (no name,
so no "me" to come back to), never Team Leads, Trainers or Team Members.
Never above your own tier: the server sends the viewer's tier as `viewAs`
('director' or 'admin', `vaTop`), the sheet offers only tiers up to it, and
that tier is the viewer again (`_view_as_within`; `_seen_me` and
`/api/me/pea?as=` won't answer for a director to the Admin Team). The
server answers every read with the viewer's own session, so nobody reads
more than they already could. A "View as" button by the badge picks Team Member, Trainer, Team Lead,
Admin Team or Director (up to their own), and for the team's roles whose day (from
the schedule). It sets `acUser`, `siIdentity` and `launchManager` and draws
again, so a change to what a role sees needs nothing here: keep reading who's
here from those. It's a look only: `siMayChange` says no while it's on, Manage
closes for the team's roles, his own tickets and uniform credit stay off the
card, and a reload is him again. Home is the Home that person sees (Tim,
Dec 7 2026: "When i do View As i want it to be identical to what they would
see"; a day off looked bare because the server's lines were left out): the
reads only the server can answer are asked for as them (`vaUrl` /
`vaQuery` in view-as.js put `?as=<name>&role=<role>` on `/api/home/lines`,
`/api/me/badges`, `/api/me/extras`, `/api/trials/mine`, `/api/me/home` and
`/api/me/pea`; app.py `_seen_me` answers it only for those who may view as, on a GET alone,
so nothing is ever saved as someone else). Their own Edit Home choices
show too, kept in memory only (`rnSeenPrefs`), and can't be changed from
there. A new per-person read for Home goes through `vaUrl` and `_seen_me`,
never skipped under View as. Still his own, so still off the card:
tickets (Tasks is off), his hospitality asks, and "New badge" goes by
what this device has seen. The person list holds only the tier picked
(Tim, Dec 7 2026; `vaRoleOf`: the Directors list, then the PIN list's role
from `/api/team/names`, then the leader list), as rows of initials and
names under On today / Later this week / Not on the schedule, never a drop
down (Tim, Dec 8 2026: it felt "a little low tech and old"; `vaPeopleHtml`):
a tap on a name starts the view, "Find someone" narrows it past six people
(typing redraws the list, never the box), the one being viewed is marked, and while it's on the
header's button is "Back to me", one tap from any view (the bar's Change
opens the sheet). Tests: `tests/test_view_as.py`.

Never the sign-in sheet while viewing (Tim, Dec 13 2026: View as "keeps
causing a freeze of the app"): a save put back under View as opened it over
the page, Sign out and all, so `siOpen` shows its reason as a line instead.
The sheet's person or View starts through `vaGo`, which lets a save of the
viewer's own that is out or waiting finish first (4 seconds at most), so it
isn't put back. Scoreboards → Waste (a team member's first tab) asked for
`/api/waste/rows` on every draw when the read failed: a failed read waits a
minute (`wpFailedAt`). Tests: `tests/test_view_as_freeze.py`.

## Active employees only

With Require sign-in on (Manage → Team and sign-in; Tim, Dec 6 2026: "greatly
restrict what a non-signed in phone can access to mainly just content about
Our Why, Training Guides, and other cultural pages ... set ups, sales
reports, cems, calendars, schedules, these should all be restricted to
signed in phones"), a phone that is neither signed in by name, a manager
session nor a shared store device (`secure/devices`) is locked out (app.py
`_locked_out`, "ACTIVE EMPLOYEES ONLY"): the state calls send it only
`OPEN_KEYS` (what Our Why and Home's greeting read) under a `~open` version,
with `locked: true`, and every other `/api/` call answers 401 except
`OPEN_API` (signing in, the state calls, Health's visit note, the token
feeds). The page (`hubLockedOut` / `hubViewOpen` / `HUB_OPEN_VIEWS` in
state-and-utils.js) shows Home (a sign-in banner and the open pages,
`rnLockedCard`, and under it a welcome for someone new with the "Before your
shift" lines from Manage → Home Page and how to sign in, both with their
Spanish shown: `rnLockedExtraHtml`), Our Why, Training Guides and Manage's PIN screen; the bar is
Home, Our Why, Guides; the computer's tabs and the waste chip follow
`body.locked-out`. It keeps no copy (`cfaBudaOps`) on the phone, and a sign-in
or a change of the switch reloads it. Off, nothing changes. Store devices are
set up in Manage before the switch goes on, or the kitchen iPad and counter
tablet see Home only. A new cultural page goes in `HUB_OPEN_VIEWS`, and any
saved key it reads in `OPEN_KEYS` (the tests check Our Why's). A Google
sign-in is checked with Google again every 30 days (`GOOGLE_SESSION_DAYS`)
and ends when its address comes off the Google accounts list. Tests:
`tests/test_active_employees.py`.

## The log in page

A device with nobody signed in lands on a page of its own (Tim, Dec 19
2026: "Can we create log in page?"; of three mock-ups he picked A, "Own
page, number pad"; project files, `login-page/`; `static/js/log-in.js`,
prefix `lg`, `static/css/log-in.css`): the store's mark, "Welcome to Ops
Hub", and on a touch screen the clock-in PIN on a round number pad, a team
PIN going in at its sixth digit (`LG_PIN_LEN`); Keyboard swaps to the box
for a manager or director PIN of another length. A computer opens on the
box beside the day's quote on navy, Google under it. Our Why and Training
Guides at its foot. While Require sign-in is on it opens on every load and
has no Not now (closing it would show nothing more); off, it comes once a
day as the sheet did, with Not now. Never a store device, a manager
session or View as. The badge's Sign in and a change that needs a sign-in
open it for someone not signed in; someone signed in keeps the sheet
(a Team Lead's PIN for a change, Who's signed in). The same sign-in call as
the sheet, nothing new on the server. The kitchen's Spanish under its few
lines. Only a 401 says the PIN is wrong; a server restarting says it
couldn't be reached. Before sign-in was required (Dec 24 2026): a
server that can't read the lists yet after a
restart signs nobody out (`unread` in `_auth_lists`; it dropped every store
iPad and phone). Tests: `tests/test_log_in.py`, `tests/test_security.py`,
`tests/test_active_employees.py`.

## Wrong PINs

Tim, Dec 24 2026: "Are there security protocols built in to prevent hackers
from spamming the pin to hack in", then "Yes, and an ability for a director
or admin to excuse a phones lockout" (`sign_in_guard.py` the rules, pure;
app.py "WHO MAY STILL TRY A PIN"; `static/js/phone-locks.js`, prefix `lk`,
`static/css/phone-locks.css`). Every five wrong PINs wait longer (`WAITS`: 1,
5, then 30 minutes) and there is a most in a day: 20 a phone (60 a store
device), 40 a person across their phones, 40 a connection for phones the hub
doesn't know (100 where someone signed in within 12 hours, the store's wifi),
200 for every such phone together, 30 of them in ten minutes. A right PIN
starts the waits over, never the day's count. A phone someone has signed in
on is known by a signed cookie (`hub_phone`, `/api/manager` only) and answers
for itself, so guessing elsewhere never locks the team out. The manager and
director PINs stop being checked after 10 wrong in a day on a phone (50 on
all new ones), and the answer is the same whether the PIN was right. Google
sign-in is never stopped by a lockout. Past the first minute the log in page
says until when and shows a four-character code (kept through a reload). A
director or the Admin Team (`session['director']`, never the shared manager
PIN) finds it on Manage → Team and sign-in and taps "Let them try again"
(`/api/manager/locks`). Phones that tried only once fold away there, since a
guesser looks like a new phone every time. Needs you has a phone locked past
five minutes and, in red, "Someone keeps guessing PINs"; never Home. Kept
across a restart in one record, `secure/signInGuard`, written only when
something locks or is let go; no address is kept, only a keyed hash. A new
way to sign in with a PIN goes through `_guard`. Tests:
`tests/test_sign_in_guard.py`.

## A store device's page

A shared store device goes back to its own page (Tim, Dec 13 2026: "Store
iPads each have a designated purpose and should remain on their intended
page ad Infinitum (timers iPad should always be on timers)"; Dec 14: "Store
devices should return to their intended page after two minutes idling.
Waste iPad theoretically should go back to the waste logging screen").
Each device's page is picked in Manage → Team and sign-in → Shared store
devices, on its row ("Stays on Waste" / "Set its page") or as it is made:
Home, Set Ups, Waste, Timers, Prep Board, Zone Resets, Food Safety or No
page (`DEVICE_PAGES` in app.py, `SI_DEVICE_PAGES` in sign-in.js, kept the
same by the tests; `page` on the device's record under `secure/devices`,
sent as `devicePage` with `/api/manager/status`). The device opens on it,
and after two minutes with no tap, key or scroll on another page goes back
(`static/js/device-home.js`, prefix `dh`, `DH_IDLE_MS`), closing a sheet
left open. Never while someone is signed in on it by name (that goes back
to the device after ten minutes by itself), never a phone or a device with
no page; a changed page is picked up at the device's next reload. Front or
Kitchen stays the device's own switch. Tests: `tests/test_device_home.py`.

## Off the roster

The X on a Set Ups roster card asks why (Tim, Nov 24 2026: "an option to
specify why they're being removed and have it documented"): a sheet of
reasons (called in, no call no show, sent home, left early, shift swap or
change, added by mistake, something else with a note), then one red button
(`static/js/roster-off.js`, "Off the roster" in theme-cfa.css). The roster
changes as it always did (`removeFromRoster`, saved through Set Ups); the
record goes to `roster_off_api.py`, one event each under
`rosterOff/events/<id>` in Firebase, never a saved-state section. It is
kept on the phone first (an outbox in localStorage, each with its own id so
the server never keeps it twice) and sent from there. Team Leads and up only,
enforced by the server: under the day's roster they see who came off and
why, with Put back (an `undo` event; the spot isn't restored), and Look back
(7 / 30 / 90 days, each person's call-ins and no-shows, every record by day);
a director's Our Team profile carries the person's 90-day count. Someone
taken off a day stays off it when the schedule is imported again
(`roKeptOff`). The note asks for no medical details. Kitchen side carries
Spanish (glossary). Tests: `tests/test_roster_off.py`.

## Lists tally and the 14-day trim

Zone Reset ticks and finished breaks are kept 14 days in the saved sections
(Tim, Nov 23 2026: every tick was carrying months of old ticks to the
database and back to every phone; Render's bandwidth). Once a day the server
(`list_tally.py` has the rules, app.py "LISTS" runs them in the background
off a load or sync, never in a start's first ten minutes) writes one record
per finished day under `lists/tally/<date>` in Firebase: each handoff's Lead
Captain (from Set Ups, else its history), items done, items in all, and each
zone's share (`zones`, Tim, Nov 24 2026: which zones are the weak ones over
time; a list, since a zone's name holds a '/'). That is
the leaders' accumulating list score (Tim: credit the Lead Captain; which
items were ticked needn't be kept), kept for good, never a saved-state
section. Only after the record is written, and after a one-time whole copy
of `ops`, `setups` and `history` under `backups/preTrim`, do ticks
(`zoneChecklistState`) and finished breaks (`completedBreaks`) older than 14
days leave their sections, with a conditional write so a save another server
took is kept. A day whose ticks sit under handoffs or zones the hub no longer
has is left as it is, never trimmed uncounted. Nothing else in those sections
is touched and no saved setting changed. A day whose ticks are already
trimmed is never written again (Set Ups still naming its Lead Captain would
count it as 0). `/api/lists/tally` (directors) adds
the records up per leader and per zone (weakest first); no page shows it
yet. The days trimmed on Nov 23, before zones were kept, got theirs once from
the pre-trim copy. Tests:
`tests/test_list_tally.py`.

## Badges

Achievement badges (`badges.py`, app.py "ACHIEVEMENT BADGES", the Badges
section of `me-page.js`, "Me page: badges" in theme-cfa.css; Tim, Nov 23
2026: "commit to this for now", more to come as he thinks it through). The
server works every badge out from records the hub already keeps for good:
the list tally (`closers` per handoff: who ticked in a zone that got
finished), Levelset PEAs, Pass tickets verified Elite, Timers, Huddle and
the hire date. Nobody types anything in. Milestones are kept; season badges
count per quarter (the PEA boards' quarters) and earlier quarters' show as a
trophy row. Bronze / Silver / Gold; the thresholds are data in `CATALOG`.
An earned level is kept under `badges/earned/<Pass id>` in Firebase, never a
saved-state section, so a trim or a dipped score never takes one away.
Who sees whose (Tim): your own on your Me page; Team Leads and up see
everyone's (`/api/team/badges`; a leader's own Me page lists the team's
badges this week). No public ranking. Left out on purpose: accountability
points and waste. Home gets one "New badge" line (`rnBadgeRow`) for a
badge first seen in the last three days, until its owner opens their Me
page on that device. Medal colours (bronze, silver, gold) appear only on
badges. Badge names carry Spanish from the glossary. Tests:
`tests/test_badges.py`.

## Talent

Talent is its own category (Tim, Dec 2 2026: "an entire category dedicated
to it"): a page (`/talent`, `renderTalent` in bottom-nav.js), a fifth group
in Hub, and a tab on a computer. It lists every page whose `PAGES` group is
`talent` that the person can open (`can()`), and shows only to someone who
can open one. Tim chose "Everything listed": New Hires, PEA Scores, Training
Guides (its own page since Dec 3 2026, see Training Guides), Trials (its own
page since Dec 3 2026), Attendance
(Set Ups' Look back), Badges (the Me page), Our Team and TX. The pages among
them are in the `talent` group; the rest are `TALENT` rows that open the part
of another page where it lives, shown by that page's own rule.

## The Talent command center

`/talent` for whoever keeps talent (Tim, Dec 23 2026: "build out our talent
hub for the sake of the talent director to have a clean infrastructure and
command center for all things talent"; of three mock-ups he picked A, "Who
needs you"; project files, `talent-command-center/`): `talent_api.py` (pure
`build`), app.py `/api/talent` (`_talent_sources`), `static/js/talent-center.js`
(prefix `tc`), `static/css/talent-center.css`. For `hcTalentFull`: directors,
the manager PIN, the Admin Team, a Talent Leader (server `_talent_access`);
everyone else's Talent stays the list of pages. It answers "Who needs help?".
Needs you, one button a row: a check-in due, last week's position on a plan
not worked, a trial to decide. This week: check-ins coming, first shifts, who
is Crushing It on every position rated (`READY_MIN` 3: a Trainer trial for a
certified Team Member; certifying goes by the month's cutoffs, below), a trial ready or behind. Where
everyone is: each person once (`STAGES`), a tap lists them. Then Trials, This
month and Tools, behind one button on a phone. Talent is the first row of
its own group in Hub and the sidebar for them, so it can be reached.

The one new record is a check-in: going well or needs support (which needs a
line), a note, who and when; events under `secure/talent/events/<id>`, never
a saved-state section, never shown to the person it is about, taken off by
who held it, a director or the Admin Team. The ladder is Tim's Talent
Director page's (`rungs`): 5, 15 and 30 shifts, then day 30, 90 and 180, from
the first shift. The build's picks until Tim changes them: only the latest
rung reached is asked for; one up to seven days early covers it; one nobody
held leaves after 14 days and counts as missed; Needs support comes back a
week later. Nobody sees or holds their own. Hires here at 90 days is
Turnover's own rule and never shows to a Talent Leader. Trials are read from
`trials_store`; a trial's `stage` and `evaluation`, `may_start` on the store
and `trStartOpen` on the page are used once Trials has them. Not on Home.
Assigning a check-in to someone isn't built. English only. Tests:
`tests/test_talent_center.py`.

## Growth plans

What someone works on next, followed up (Tim, Dec 23 2026: "love that, lets
do it"; the Certification Review asks for areas to focus on and nothing
brought them back up; of two mock-ups he picked A, "Inside Talent and Needs
you"; project files, `growth-plans/`): `growth_api.py`,
`static/js/growth.js` (prefix `gr`, drawn with Talent's `tc-` pieces),
`static/css/growth.css`. It answers "Who needs help?". No page of its own and
never on Home. A goal is what they are working on, "We will know when", a
coach and the day to check back; two open at once at most. That day it is on
the coach's Needs you (`grNeedsYou`, `growth` on `/api/home/lines`, amber from
three days before, red from the day; a goal someone gave them is a New row
until opened) until they say Got there (closes it), Getting there or Stuck
(says what is in the way), with the next day to check back. The sheet shows
what the hub knows of a position the goal names: the latest PEA and the one
before the goal, shifts on it since.

On Talent (`growth_api.talent`, joined to `talent_api.build`'s lists): your
own follow-ups, anyone Stuck, another coach's a week late; This week also has
"No growth goal yet" for 30 days after a trial's decision or a Certification
Review, its next steps one tap from being the goal (a review's words only for
those who read reviews, never a Talent Leader); a Growth plans card opens the
whole list. On a profile's PEAs and training, under Next level, the person
sees the goal, their coach, the day they talk next, the position's guide and
goals reached, never how a follow-up went or a note (kitchen's Spanish).

The build's picks until Tim changes them: whoever keeps talent
(`_talent_access`) sets goals, changes the coach and sees them all, never
their own; Trainers and up coach and follow up on theirs. Events under
`secure/growth/events/<id>`, never a saved-state section. View as is a look
only. Tests: `tests/test_growth.py`.

## Certification at the month's cutoff

The certified pay rule, flagged by the hub (Tim, Dec 23 2026: "we probably
want to have an automatic flagging system to follow that rule ... the last
Thursday of the month is the deadline"; of two mock-ups he picked A, "Inside
Talent and Needs you"; project files, `certification-watch/`): `cert_watch.py`,
`static/js/cert-watch.js` (prefix `cw`, drawn with Talent's `tc-` and growth's
`gr-` pieces), `static/css/cert-watch.css`. It answers "Who needs help?". No
page of its own and never on Home. The cutoff is the last Thursday of each
month (its own day counts; the flag shows the next morning), the first Thu,
Dec 31 2026. Not certified and all green at a cutoff: the next month is
probation; still all green at the next, their evaluation is due. Certified
and under green on a PEA at a cutoff: probation (the PIP); still under at the
next, the conversation, and certification comes off.

How the gaps were filled (shown to Tim on the first picture, not yet
confirmed one by one): green is Crushing It on every position rated, three at
least, on the side they are rated on most; one position under is enough, red
the same as yellow, and it need not be the same one twice; back to green ends
the probation; a slip before certifying starts over; no new PEA, the last
score stands, and from a week before the cutoff someone on probation with none
is listed; Certified Team Members only for now. Only cutoffs after their level
was last set, or after a conversation, count. The build's: an evaluation held
and not passed is asked for again at the next cutoff they are green; someone
in a Team Member trial has the trial's own.

The hub flags and a leader decides: no level or pay changes by itself. Where
someone stands is worked out from the dated PEAs each time (`stand`), nothing
stored; what leaders did is events under `secure/certWatch/events/<id>`, never
a saved-state section: told, the evaluation's day, the talk (off or keep, with
what was said), the steps after it came off, taking a talk back. Whoever keeps
talent sees the flags, says "I've let them know" and books; directors and the
manager PIN hold the talk; the steps (pay rate, tell them when it changes,
then the level back to Team Member, which needs the pay first) are the Admin
Team's and directors', and a Talent Leader never sees them. The talk's day is
the day certification came off; the day pay changes is read from the HR file
(a pay entry marked "Certification removed", the date only, never the rate).
"Ready to certify" on Talent now waits for the second cutoff. On `/api/talent`
(`cert`), `/api/home/lines` (`certwatch`) and `/api/certwatch`. View as is a
look only. English only. Tests: `tests/test_cert_watch.py`.

## Role areas

A Team Lead's focus opens that role's area in full (Tim, Dec 11 2026: "I
want Dominique Miller and Jacob Cantu to have special and full access to
the talent page. And we would want to create something similar for each
role"). The grant is the leader list itself (`leaderRoster`, the Focus
chips in Manage → Team and sign-in; manager-only, so only directors, the
Admin Team and the manager PIN change it): `ROLE_AREAS` in app.py and
sign-in.js, one line a role (tests/test_role_areas.py keeps them the same).
Server `_area_lead(area)`: a Team Lead signed in by name whose leader roles
open it; page `siAreaLead(area)`, read from `siIdentity`, so View as shows
theirs. Talent Leader opens Talent on the line Tim picked ("Development,
not records"): New Hires in full, Change plan included (`_talent_access`,
`hcTalentFull`); Profiles of everyone but directors and the Admin Team,
with a Team Lead's Overview and Growth (`scope` 'talent' in
team_extras.py), Tenure with it; Trials: start one and change its coach
(`talent` in trials_api.py), never their own. Closed to them: birthdays and
ages, permits, PTO, uniform credit, career goals, points, Levelset notes,
PINs, adding or removing people, levels and the next-level steps (they
drive certified pay), Turnover and departures, certifying, extending or
removing a trial. Never widen `hcAllowed` or `_turnover_access` for an
area: the Schedule Builder and the people records go by them. Tests:
`tests/test_role_areas.py`.

## Tenure

How long the team has been with us (Tim, Dec 9 2026: "who is within their
first 90 days, 180 days, 2 years, etc"): a view of Profiles, People |
Tenure | Team (`/talent/profiles#tenure`; a "Tenure" row on Talent opens it;
`static/js/tenure.js`, prefix `tn`, `static/css/tenure.css`). It reads
Profiles' own list (`/api/profiles`: the PIN list and the Directors, leavers
out, each with Profiles' hire date), so who sees whom is Profiles' rule:
Team Leads their Team Members and Trainers, directors, the Admin Team and
the manager PIN everyone (the build's assumption, leaders and up; Tim may
change it). Front / Kitchen (the side the rosters show) and role chips; a
navy banner with the typical (median) time with us; a bar a band, a tap
for its names, newest first; Coming up, who crosses into the next band in
30 days (`TN_SOON_DAYS`); No hire date yet, with where to fill it in. The
bands are `TN_BANDS`, one line each (`under`: "90d", "6m", "2y"), by the
calendar. Nothing saved. English only. Tests: `tests/test_tenure.py`.

## Training Guides

A page a position (`/talent/guides`, under Talent; `static/js/position-guides.js`,
`static/css/position-guides.css`; Tim, Dec 3 2026). Tim sent the store's
Positional Excellence Cards and Training Guides as pictures (94 pages, 44
MB) to replace the hub's training resources, but "I dont want to add
everything in those files yet"; he picked "OMD and Primary as a sample". Typed, never pictures. The list is
the positions by side (the kitchen first for someone on the kitchen's
floor); a tap opens one (`/talent/guides#omd`, a step back undoes). A
position is its card over its guide: the role description on navy, the
five steps with the card's line each (a tap opens what the Training Guide
says under that step, from `training-guides.js`, the guides the hub already
had), "You are winning when" (green ticks) and "Ask for boost when" (red).
A position with no card yet shows its guide alone, steps open. `PG_CARDS`
is the store's card word for word, as printed: only OMD and Primary until
Tim has seen them; don't add the other twelve, or reword a card, without
him. A card's five steps must be its guide's five steps (the tests check).
Everyone can open it, a signed-out device too (the guides were on TX, which
the team's site never showed). The kitchen's positions carry Spanish under
the English: the card's from the store's own Spanish card (`es`), the
guide's from `training-guides.js`, labels from the glossary; front of house
stays English only. The old accordion at the foot of TX is still there
until Tim approves the look.

Made more useful and better looking the same night (Tim, Dec 3 2026: "see
if we can elevate the aesthetic or functionality"). "Find in the guides"
at the top of the list searches every line of every card and guide
(`pgIndex`, `pgSearch`: two letters at least, capitals and accents don't
count, the kitchen's Spanish too, a position by its name first, the lines
that say the words together before the rest); a result opens its position
at its own step. Typing redraws what is under the box, never the box
(`pgRenderList`). Someone signed in by name who is on Set Ups today gets
"Your position today" over the list (`pgToday`: their spots as positions,
the way the PEAs read a spot, `PG_OF_POSITION`; a zone or Lead Captain has
no guide), one tap to its guide. The kitchen's pages have Both / English /
Español (`pgLang`, kept on the device as `cfaBudaGuideLang`; Both is the
start and the hub's convention, Español shows the Spanish as the page's
own text); the front has no switch. A position's foot has the positions
before and after it on its side. The look: the role's first sentence in
big type on the navy banner, the five steps as a path (numbers joined by
a line), "You are winning when" on a washed green card and "Ask for boost
when" on a washed red one, a line under each position in the list (its
card's first sentence, else its five steps) and a "Card" pill on the ones
that have one; the cards rise in when the page or a position opens, never
on a tap inside it, only for those who haven't asked for less motion. The
hub draws the open page again when saved data comes in (`stateRerender`):
`pgActivate(opened)` then keeps the steps that are open and what is typed.

Not yet here: the leader role guides, the videos behind the pages' QR
codes, a link from a new hire's Home. Tests:
`tests/test_position_guides.py`.

## Celebrate

Birthdays, work anniversaries and shout-outs (Tim, Dec 3 2026: he is
"partially taking over on things like birthday celebrations, anniversary
celebrations, team acknowledgements"): its own page, `/celebrate` (People in
Hub, a row in the computer's Experience menu, and TX points to it;
`celebrate_api.py`, `static/js/celebrate.js`, `static/css/celebrate.css`,
which borrows trials.css's `tr-` pieces). Nobody types a celebration in:
they come from the birthday and hire date in Profiles, for the people on the
team today (`_pass_people`: the PIN list and the directors), matched by name
the hub's one way (`match_profiles`: the exact name, then the one spelling
rule only where it points one way). Everyone signed in by name or the
manager PIN sees this month's, the name and the day only, never a year or an
age (Tim, Dec 4 2026, "Everyone signed in, day only"); never a signed-out
device. The planners (`_turnover_access`: a director, the manager PIN, the
Admin Team, who already see birthdays in Profiles) get Coming up: the last
week and the next three, the age someone turns, what went by unmarked in
red, a Celebrate button that keeps how (card, treat, huddle, gift, something
else with a note), and who has no birthday or hire date on file. Team Leads
and up give shout-outs naming a value (Hospitality, Hustle, Humility);
everyone signed in reads them; the giver or a planner takes one down. Events
under `celebrate/events/<id>` in Firebase, one record each, never a
saved-state section. TX's old typed-in celebrations (`txData.celebrations`,
the build's sample data) are no longer shown; the saved key is left as it
is. TX, GX and LX themselves stay as they are for now (Tim, Dec 4 2026:
more content and graphics later). TX's three Connecteam form links
(uniform, supplies, time punch) are gone (Tim, Dec 4 2026); those forms
are in the hub's Forms. English only. Tests:
`tests/test_celebrate.py`.

## Scoreboard

The store's 4DX scoreboard (Tim, Dec 4 2026: "Build the Scoreboard and Our
Why pages as mocked up"; `scoreboard_api.py`, `static/js/scoreboard-week.js`,
`static/css/scoreboard-week.css`, prefix `sbw`, Quarter's `sbq`): the
Scoreboards page (Dec 8 2026), five tabs, This week, Quarter, Waste, Guest
and Zones (see Tab bar and header). On the simplified site the team gets
Waste and Zones (`sb-not-waste` hides the rest); a director opens on This
week. This week: the Wildly Important Goal (`SBW_WIG`, $12M in sales by Dec
31 2026; a new year is a new number there) from the year's sales the uploads
hold (`rpWigPeriods`, else Guest Obsession's typed figure), with what it
takes a selling day (Monday to Saturday, not Thanksgiving or Christmas) only
while the figure is under a week old; six lead measures the hub keeps by
itself, added up on the server by the store's week for the quarter
(`/api/scoreboard`, Team Leads and up and the manager PIN; read only,
nothing stored): PEAs a day (Levelset, the PEA Scores page's read), Zone
Reset items ticked on finished days (the ticks, else `lists/tally`), timer
cycles on time, pre-huddles written out of the dayparts started (Front and
Kitchen), days with a finished food safety walkthrough, finished days under
the waste limit. Each tile shows this week, the last six weeks as bars and a
tap to its page. `GOALS` are the hub's starting numbers except the PEAs'
(pillar 2: 15 a day) until Tim sets his own. Guest: OSAT, speed of service
and DT rank from the uploads, each with its date, red past 14 days; they and
"All of Guest Obsession's numbers" open the Guest Obsession panel (no tab
of its own now, a "‹ Scoreboard" back). Quarter: the measures week by week
(this week first), LX's Business Metrics (moved from the LX tab, same ids,
lx-quarters.js) and the cards that were on Waste but aren't waste (safe
count, zone resets, food safety, custom scoreboards). On the Zones tab (it
was under Quarter's measures until Dec 8 2026), Zones this quarter (Tim, Dec 7 2026, his pick for where leaders see which
zones keep getting missed; `zone_board`, `zoneBoard` on `/api/scoreboard`,
`sbwZonesHtml`): each zone's items ticked out of its items at every handoff
of the quarter's finished days, weakest first, a bar against the zones goal,
and the handoff it's missed most at; days the hub can't split by zone
(trimmed before the tally kept `zones`) are left out, never counted as
none. The TX tab (two links)
and the LX tab are gone; the GX, TX and LX pages themselves are as they were.
English only. Tests: `tests/test_scoreboard_week.py`.

## Leaderboards

Its own category, the seventh (Tim, Dec 11 2026: "leaderboards should be
accessible to all and we will have a few different leaderboards"; on the
card he picked its own category over a page under Scoreboards; he approved
the mock-up). One page, `/leaderboards` (`leaderboards.py` the rules,
app.py "LEADERBOARDS" reads and serves, `static/js/leaderboards.js`,
`static/css/leaderboards.css`, prefix `lb`). Three tabs, each person only
their tier's (Tim: "Show them only the ones that pertain to their tier";
`TABS_FOR`): Team for everyone signed in, Trainers for Trainers and up,
Leaders for Team Leads and up (Team Leads also seeing Trainers is the
build's reading). Week / Month / Quarter. Nobody types anything in: Team is
zones finished (the tally's `closers`; `zoneClosers` per zone gives the
Specialists: each zone's pro, the utility player, streaks), shift wins
(post-huddle) and shout-outs received; Trainers is PEAs given, people rated
and the new hire PEA rate (`home_lines.pea_rate`'s count); Leaders score
rates (Tim: "scoring someone on their rate of completion"; `RATE_MIN` 3 to
be ranked): timers on time, zone resets as Lead Captain, PEAs on your shifts,
huddles closed, priorities hit, waste by its deadlines, Set Ups ready on
time; and counts: PEAs given, food safety walkthroughs, shout-outs given.
PEAs on your shifts count shifts, not submission times: a PEA credits the
last shift that person worked that position before it, up to a week back
(`pea_shift_credit`); the leader is the front's Lead Captain, on the
kitchen the Team Leads and directors placed that daypart. Below Team Lead a
board is the top five and your own row (`_cut`), never who is last. Set Ups
ready on time (Tim, Dec 11 2026): AM (dayparts before 2 PM) by 8 PM the
night before, PM (Mid, Dinner, Close) by 10 AM that day, no grace; ready is
the first moment every spot is filled, noted by the page when it saves Set
Ups (`lbSuCheck`, POST `/api/leaderboards/setups`), one record a side and
half under `leaderboards/setups/<date>`, never a saved-state section;
credit to whoever filled the most spots; a half whose schedule wasn't in by
its deadline doesn't count; a call-in after doesn't undo it. Worked out at
most every five minutes a period, nothing else stored. Colour (Tim, Dec 11
2026: navy alone was "a little too one note"): each board wears its own
accent (`LB_ACCENT`, the zones' identity colours, never red) on its chip,
card edge, podium and bars, and each person an avatar colour of their own
(`lbAvHtml`); medal colours stay on badges. Made simpler the next day
(Tim, Dec 12 2026: "a little confusing and complex ... just 1 or 2 really
important things for each tier ... its a bit hard to use"): each tab shows
two boards (`SHOWN` in leaderboards.py: Team, zones finished and
shout-outs; Trainers, PEAs completed and new hire PEA rate; Leaders, zone
resets as Lead Captain and timers on time), one card each under the other
(side by side from 960px), headed by its name and how it's counted; This
week / This month; the tab opens on your own tier; a leader's "Show all".
No board chips, list of boards, specialists or leader of the week on the
page. Every other board is still worked out on the server; its id in
`SHOWN` brings it back. English only. Tests:
`tests/test_leaderboards.py`.

## Our Why

Who we are and how we win (Tim, Dec 4 2026; `/our-why`, `static/js/our-why.js`,
`static/css/our-why.css`, prefix `ow`), People in Hub and Our Why in the
computer's Experience menu, for everyone, a signed-out device too (the
Vision, Mission and Values were on everyone's Home until Nov 2026). Nothing
is typed or saved here: Vision, Mission and Values are Manage → Home Page's
(`homeData`, "***Headline***" then the rest; a headline in capitals reads in
sentence case), the six pillars LX's (`lxPillars`; three first, a tap shows a
pillar's focus and initiatives), Wave Theory Guest Obsession's four, and Your
next role the growth track's (`eoiRoles`, `growthTrack`), opening on the role
after your own. The Expression of Interest form stays on TX, for directors.
English only. Tests: `tests/test_scoreboard_week.py`.

## Trials

The Trainer and Team Lead trial trackers, rebuilt from scratch (Tim, Dec 3
2026: "an antiquated ui and structure... start completely over"; he picked
"Build it as mocked up"): one page, `/talent/trials` under Talent
(`trials_api.py`, `static/js/trials.js`, `static/css/trials.css`). A trial
is the playbook's items in its weeks (Trainer: 30 days, four weeks; Team
Lead: 90 days, six two-week blocks), each signed off by a leader who
watched it on the PEA scale (Not yet / On the rise / Crushing it) with a
line on what they saw; On the rise or better signs it off, Not yet needs a
note and keeps it open. A week that ended with items open is "behind"; the
last six days ask for a decision: certify, extend two weeks, or not yet
(a reason unless certified). The board puts what needs someone first; the
person's page shows this week, the trial's numbers the hub already keeps
(PEAs given, huddles, handoffs as Lead Captain; app.py `_trials_numbers`),
the weeks, the sit-downs and the decision. Team Leads and up see every
trial and sign off, never their own; directors and the manager PIN start,
change the coach, decide and take one away; the person sees their own, can
say "I'm ready" and gets a "Your trial" line on Home (`trHomeRow`, section
`trial`). Nobody else sees it (`trShown`). The rules live on the server
only. Events under `trials/events/<id>` in Firebase, one record each, never
a saved-state section, so it never touches `/api/state/sync`. The old
trackers' saved keys (`trainerTrainees`, `trainerProgress`,
`teamLeadTrainees`, `teamLeadProgress` in `people`) are left as they are,
still loaded and saved; their trials were carried over once as events with
fixed ids (`legacy_events`, `trials/imported` marks it done). The items are
the old trackers' playbook items, word for word, until Tim's playbooks are
checked against them. English only (FOH leaders), but the Home line carries
its Spanish. Tests: `tests/test_trials.py`.

One path (Tim, Dec 23 2026: "a button a director can push to open up a
checklist of pre-work to get the trial started"; "completing the actual
evaluation in operations hub"; "Our talent director will be the one person
who has the functionality to start someone's team member trial, trainer trial
and/or team lead trial"; of two mock-ups he picked A, "One path on the trial
page"; project files, `trial-evaluations/`). `trial_prep.py` (the lists and
areas, pure), `static/js/trial-path.js` (prefix `trp`, loads after trials.js),
`static/css/trial-path.css`. A Team Member has a trial too (`member`, 30 days,
no items of its own: their plan is New Hires'). Four stages on the person's
trial (`stage`): Getting ready, Trial, Evaluation, Decision; the board groups
by them. Pre-work (`PREP`: resources and touchpoints) is copied onto the trial
as it starts and Day 1 waits for it (`begin`); one started for a day already
past is under way with none. Passwords and keys, Team Lead only, are the Admin
Team's or a director's to tick: never a place to type one. The evaluation is
booked, the person rates themselves, the coach writes notes, then leaders
score the areas (`AREAS`: the 3H for a Team Member, the Trainer's five
pillars, the Team Lead's five responsibilities) on the PEA scale beside what
the hub knows; 2.5 passes (`PASS_SCORE`). The person never gets a score, a
leader's note or the coach's notes before the decision, nor the notes after
it (`private`). Certify (directors) also needs Pathway, every PEA and next
steps, and sends the Certification Review itself first
(`forms_api.send_certification`, one a trial), so the Admin Team's steps start
the one way; if it can't be sent, no decision is kept. Extend starts another
evaluation. Who starts trials: the talent director a director signed in by
name picks on the page (`director` event), alone; until one is picked, as
before (directors, the manager PIN, Talent Leaders). That person also changes
the pre-work lists (`preplist`, for trials started after it). What waits on
someone is on Needs you (`waiting`, `trials` on `/api/home/lines`), never a
Home card. The lists and areas are the build's draft until Tim's paper
evaluations are in. The person's own trial carries the kitchen's Spanish.

## New Hires

Hours at each position in a new hire's first 60 days (Tim, Dec 2 2026: "to
track their development and how much experience they have in each
position"): its own page (`/talent/newhires`) under Talent for those who see hire dates in Our Team (`hcAllowed`; server
`_turnover_access`), day numbers only (`trainee_hours.py`, app.py
`/api/newhires/hours`, `static/js/trainee-hours.js`). Day 1 is their first shift in the
restaurant, not the hire date (Tim, Dec 17 2026: "hire date could be when
they're first onboarded, a week before they actually start in the
restaurant"): their first day on the schedule, Set Ups, the kept days or the
set-up history from two weeks before the hire date to a month after it
(`first_shift`, `EARLY_DAYS`, `START_DAYS`). Until that day they are
"Starting soon" on the page (`starting`: the name and the first shift if
the schedule has it, never the hire date). The hire date itself stays
Profiles' and Tenure's. The PIN report sets no hire date and puts nobody on
New Hires (Tim, Dec 17 2026: he sets hire dates himself). A name in Our Team finds its schedule
name by the same words or a short first name ("Alex" for "Alexander");
one found nowhere on the schedule says so on its card (`unseen`). Someone
"In training" on the schedule with no hire date in Our Team is counted
too, Day 1 their first shift the rosters hold (`schedule_trainees`,
`noHireDate`; Tim, Dec 2 2026). Nobody types anything:
where is the spot Set Ups shows at the end of the day, when is the shift on
the roster; a spot gets the part of the shift inside its daypart (the first
daypart from the shift's start, the last to its end), two spots in a daypart
share it, "Primary/Machines" splits, and shift time with no spot is "Not on
Set Ups". Positions are Levelset's (`SLOT_RULES` must match `PEA_SLOT_RULES`
in pea-ratings.js; `DAYPARTS` must match zone-reset.js). Set Ups and the
rosters keep two weeks, so once a day, beside the lists upkeep, each finished
day they still hold is written for good under `training/hours/<date>`
(rewritten while held, so a late edit counts), never a saved-state section;
older days come from the set-up history, the whole daypart, marked "est.".
Scheduled time, breaks included, not clocked time.

The six-week training plan sits at the top of the page (Tim, Dec 2 2026:
"a clear, easy to read schedule with what positions new hires are assigned
to and have already completed", for 15-20 new hires at once). Each new hire
has their own rotation (Tim's New Hire Journey page, Dec 2 2026: every week
each new hire is on a different position), set on their card with Change
plan by whoever can open the page (`/api/newhires/plan`, one record a person
under `training/plans/<key>`, never a saved-state section); until then
`DEFAULT_PLAN` (Front: OMD, Bagging, iPOS, Drinks 1/3, Drinks 2, Host, Strengthen weakest, seven weeks;
Kitchen: Primary, Secondary, Machines, Breader, Prep, Fries). A week names one
of `PLAN_CHOICES` (Drinks 1/3 and Drinks 2 are separate weeks; Tim, Dec 2 2026) or the flex week
(`WEAKEST`, picked at the Week 5 touchpoint; counts any shift until then).
Behind on a position? Add it again (up to `MAX_WEEKS`). Weeks are the
store's calendar weeks, Monday to Sunday, Week 1 the one their first shift
on or after Day 1 falls in (`plan_start`; Dec 4 2026: the December class was
hired Nov 24 with no shifts until Nov 30, and an empty Week 1 put every
position a week late, on the board and on Set Ups) (Journey page: Week 1
Dec 1-5, Week 2 Dec 7-12). A board a side: a row a new
hire, a column a week, the week's position by its full name in its cell (the board scrolls sideways on a phone, names pinned). It tracks true
shifts worked, not hours (Tim, Dec 2 2026): a week that ended is done with
at least one shift on its position, missed (red) with none; the running week
is ink, later weeks pale. Shifts that week on other positions show under it ("+1 Host",
`elsewhere`) but don't count toward it (Tim, Dec 2 2026: a new hire who
worked Host in their OMD week read as "0 shifts"). A week reads "1 of 3": shifts on
its position out of the shifts they were scheduled for that week (Tim, Dec 2
2026: "utilize the hotschedules roster"): days worked, days they came off
the roster as a call-in, no-show, sent home or left early (Off the roster,
`roster_off_api.fold`; a swap or a mistake isn't counted), and days still to
come on the roster. A shift with no Set Ups spot is scheduled but not on the
position; the card spells out each gap (`thWeekDetail`). Under each week is their last PEA on that position by the end of that
week (Tim: "so leaders dont just see a checkmark"; `week_pea`, from the same
ratings as the PEA each shift below), tinted by Levelset's tier.
Their side is where most of their hours are. A PEA for every shift (Tim,
Dec 3 2026: "verify if a pea was completed for their corresponding shifts
and track which days are missing PEA submissions"): each finished day Set
Ups had them on a spot (not a day only on the roster, nor one they came off
it as a call-in or no-show, unless a PEA was given; Tim, Dec 3 2026: two
days he didn't work read as missing; listed on the card as not counted) has its PEA when Levelset holds a rating of that
new hire dated that day, store time, one before 4 AM counting for the night
before, any position (`pea_shifts`). The ratings are read from Levelset
itself (app.py `_new_hire_peas`, the PEA Scores page's read), else the last
sync, said on the page; names match only the hub's one way
(`pea_mine.match_name`), never a guess. The board's row says how many
shifts have none; the card lists those days in red; a director's Profiles
PEAs and training tab carries the count. A missed week sorts first; a row opens the
person's card, which lists the six weeks. 60 days here, and
on Set Ups' "New · Day N" tag since Dec 17 2026 (one window: see
Onboarding a new team member). Someone marked not in training or Done
training is off the page, the roster's tag included. So is anyone who has
left (Tim, Dec 22 2026: "if we offboard somebody, its not removing them from
the new hires list"; `_left_team` in app.py, `left_names`): a departure past
its last day, or off the PIN list and not explained yet, off Set Ups' New
tag and Home's line too; notice keeps them through their last day, adding
them again brings them back. Their hours, plan and PEAs are kept, and a
trainer's PEA rate still counts those shifts. Tests:
`tests/test_trainee_hours.py`, LeftTheTeam in `tests/test_onboarding.py`.

A person's card reads top to bottom (Tim, Dec 4 2026: "easy for the human
eye to decipher quickly"; `thPersonHtml`): the name with one pill (On
track, N missed weeks, Plan done); This week, the position in big type
with its PEA and the week's shifts as dots (on it, another position, no
spot, call-in or no-show, still to come; `thSplit` makes them add up) and
one plain sentence; three tiles (weeks done, PEAs, hours); the shifts
without a PEA, three in sight and the rest folded; the plan a line a week,
folded shut with Change plan inside (Tim, Dec 4 2026: "a dropdown so it
takes up less space"); hours at each position. Days with a PEA, days not counted, notes and day
by day are folded. Two columns from 760px. Nothing on it is new data.

The PEAs tile on the card opens the PEA days on a sheet (Tim, Dec 6 2026:
"see a visual on which day's were completed or missed and which trainer
missed submitting a pea"; `thPeaSheetOpen`): a calendar from Day 1 through
yesterday (green PEA, red none, grey not counted, pale not on; a tap on a
day says what happened), each trainer with their shifts and how many have
no PEA, and the days without one. The tile stays the other tiles' shade
when PEAs are missing (Tim, Dec 9 2026: "I don't like it being red if we
miss a single submission"), green when every shift has one. The trainer is Set Ups' pairing
(`trainPairs`: the day's pick, else the standing trainer when both worked
that side that day; `day_trainers`; the standing trainer is off for now,
Tim, Dec 17 2026: "we probably don't need that functionality at all for
the moment": no "Keep for 30 days" on Set Ups, no `std||` key read and any
left cleared, `NH_STANDING_SHOWN` in new-hires.js and
`trainee_hours.STANDING_TRAINER` bring it back), kept for good beside the hours under
`training/trainers/<date>` because day picks go after two weeks; a day
with nobody paired says "No trainer paired on Set Ups". A PEA from anyone
that day still counts.

Each PEA on a card with its score and note (Tim, Dec 17 2026: "can it
attach the score and notes from the PEA as well?"): the days with a PEA, on
the card and on the PEA days sheet, show each PEA's score as the board's
tier chip, its position, who gave it and when, then the rater's note as
written, folded past `TH_NOTE_FOLD` characters. The note is My PEAs' rule
(`_pea_reads_notes`: Trainers and up, never on their own ratings), matched
to its rating the way My PEAs matches it (`pea_mine.history_for`, app.py
`_new_hire_peas(notes=, reader=)`); the score is for everyone who opens the
page. A row a new hire (the same day): with more than one, each card is
shut to a row (initials, name, day, the pill, this week's position and
PEAs missing) that opens on a tap (`thOpen`, in memory), one alone opens
by itself, and a board row opens its card; "Find a new hire" over the
board narrows the board and the cards as typed (every word, accents
ignored, `thApplyFind`), one match opening. Tests: in
`tests/test_trainee_hours.py`.

The plan shows on Set Ups to Team Leads and up (Tim, Dec 3 2026: "directors
can plan all new hires positions"; `plans_ahead`, sent with
`/api/setups/newhires`, `nhPlanTagHtml` in new-hires.js): "Plan: OMD" beside
a new hire's name in the picker, green when the spot being filled is their
week's position, and amber on their row only when they sit somewhere else.
Names, weeks and positions only, in memory. Nothing is placed or moved by
itself and Fill is as it was. Tests: `tests/test_new_hires.py`.

A trainer only in a position's first week (Tim, Dec 18 2026: "once an in
training team member moves past their first week of training in a
position they no longer need to be assigned a trainer for that
position"): `/api/setups/newhires` sends `firstWeeks`, when each position
a new hire has worked ends its first week (`trainee_hours.first_weeks`:
the calendar week of their first shift on it, or its week on their plan
when that ends later). On a spot whose positions are all past it the row
no longer asks "Pair a trainer" and the sheet says "No trainer needed",
the trainers folded under "Pair a trainer anyway" (`nhPastFirstWeek`). A
position not worked yet, a zone, or no word from the server still asks.
Tests: TrainerOnlyTheFirstWeek in `tests/test_new_hires.py`.

Taken off is taken off (Tim, Dec 21 2026: a team member paired with a
trainee, removed and added back, was still paired): the pairing
(`trainPairs`) is saved for the day, apart from the spots, so anything that
takes someone off must end it too. Off the roster ends the day's pairings
they were in (`nhEndPairingsFor`); off their spot, with none other in that
daypart, ends it there (`nhEndPairing`; a `<side>||<date>||<trainee>||
<daypart>` key of '' while the new hire has spots in other dayparts, else
the day's key goes). A move to another spot keeps it. Tests: TakenOff in
`tests/test_new_hires.py`.

## Schedule Builder

The hub's own schedule, in place of HotSchedules (Tim, Dec 3 2026: "replace
pretty much"; his one complaint was typing Casey's finished spreadsheet into
HotSchedules by hand). Phase 1 of the plan (the phases, Tim's answers and
what he hasn't decided are in project memory, `scheduler`): a page at
`/schedule/build` (`schedule_api.py`, `static/js/schedule-builder.js`,
`static/js/schedule-import.js`, `static/css/schedule-builder.css`; prefix
`sd`, the reader's `sdi`), under People in Hub and as a row on the team's
Schedule page, for those who see hire dates and birthdays (`sdShown` is
`hcAllowed`; server `BUILDERS`: a director, the manager PIN, the Admin Team).
A week (Monday to Saturday) is a draft until it is published; a change after
that is a draft again ("3 changes since it was published") and the team keeps
seeing the published one. Shifts live one record each under
`sched/weeks/<monday>/draft|live/<id>`, the rules under `sched/rules`, every
rule change under `sched/rulesLog`, remembered name matches under
`sched/names`: never a saved-state section, so it never touches
`/api/state/sync`. A save sends only the shifts that changed.

Three asks from Tim on Dec 4 2026 (tests: `tests/test_schedule_edits.py`,
the page's own logic run in node). **All**: a first tab beside Front, Kitchen
and Truck & office with everyone's shifts on one grid ("a way to see
everyones shifts on one tab"), each person once, under the side most of their
hours are on (`sdHomeTab`), a shift on another side tagged with it; a day on
All lists each side under its name, and with a forecast shows Front and
Kitchen together (`snDaySide`). The tab last open is kept on the device
(`cfaBudaBuilderSide`); a device that never chose opens on Front. **Drag and
drop**: on the week's grid a shift is dragged to another day or another
person (`sdMoveShift`; pointer events, so a mouse drags once it moves and a
finger after a short hold, and a swipe still scrolls); a tap still opens it.
Handed to someone else the shift is theirs (a Team Leader's only if they are
one). The last move has Undo on a strip over the week, and a shift's sheet
has its day, so a phone can move one too. **A published week asks first**
("clear confirmation when beginning an edit and then publishing a new
version... failsafes"): once a week is published nothing in it changes until
the builder says yes to "Edit this week" (`sdLocked`, `sdEdit`: a tap on a
shift, an add, a drag, Bring in and Copy last week all go through it; asked
once a visit and again after a publish, a discard or another week). The strip
says where the week stands (published, changes not published, editing).
Publishing over a published week is "Publish a new version?" and lists every
change, what was removed first; Discard changes (`/api/schedule/discard`)
puts the draft back to the published week and never touches what the team
sees. The lock is the page's, a guard against a slip, not a permission: the
server takes a builder's change to any week. Not built: going back to the
version before the last publish.

Bring in a schedule reads a spreadsheet or a paste (`sdiRead`): a row a
person and a column a day ("6a-2p", "6-10 / 2-6", "OFF"; a row that only says
FOH or Kitchen heads the people under it; "Leo Park (TL)" is a Team Leader),
a row a shift, or the HotSchedules Weekly Roster export, which is the shape
of the roster file the store builds with Claude today (Tim's sample, Dec 3
2026: it read whole, 262 shifts; someone "In Training" has no side in it, so
the builder asks). Nothing is kept
until the builder has seen what was read: names that need matching (picked
once, remembered), people the sheet gives no side, and every cell it could
not read, listed by row, never guessed ("5p-close" is not a time).
A time typed with no a.m. or p.m. (`shiftTimesRead` in shift-time.js,
also Set Ups' Add Team Member) starts in the morning from 5:30 to 11:59;
a start of 5 (5:00 to 5:29) is always 5p (Tim, Dec 17 2026: "5:30 is the
earliest a.m. shift, and we also don't schedule any 5:30 p.m. shifts"),
so the Saturday truck's 5:00a is typed "5a". Tests: `tests/test_shift_time.py`.

The rules are a list Tim can see and change (`RULES`: minors; hours in the
week, days in the week, long and short shift, close then open, break, double
booked; the shapes of a floor shift: split, short morning, leaving in the
lunch rush, late clock-in, out at close or after cleanup; leader on the
floor, people on the floor (Front and Kitchen), truck, store hours; someone who has left, not on the team
list), each with a switch, a level (must fix / worth a look / good to know)
and its numbers. Where the store's own weekly build states a law the
starting number is the store's (Tim, Dec 3 2026, the build files he sent:
flag over 45 paid hours, five days, 9.5 hours a shift and 10 with the Truck
first, 3 hours at least, 9 hours between a close and an open, nobody off
between 11:30a and 1:00p or in after 5:00p, close 10:00p and 11:00p Friday
and Saturday with 30 minutes of cleanup, a Team Leader on each side from
5:30a through cleanup, and the fewest people each side needs every 15
minutes of the day: `floor_need`, the numbers the rule's, the windows in
the code; the Truck isn't counted and people in training count up to two);
the rest are the build's assumptions until Tim sets his own. Run over that build's finished week the check finds what its own
audit lists as exceptions and nothing else; keep it that way. Hours in the
week counts paid hours, each shift's unpaid break taken off (the store's
9.5-hour shifts are 9 hours paid); every other number is scheduled hours.
The check runs on the server only (`check`); ages come
from Profiles and leave the server only as a flag's words. Must-fix does not
block publishing: the sheet says what is still open and asks. Nothing on the
builder reads the food handler permit (Tim, Dec 6 2026: "i dont want to see
flags or notifications about expired food handlers permits"): the rule is
off the list and the check, and a switch saved for it is ignored. Permits
stay in Profiles; don't bring the flag back without Tim.

While HotSchedules was down (Dec 13 2026: Tim, "sharpened, made more
accessible"): a week not built here that Set Ups already holds (a roster
brought in through Uploads) says so on the builder's banner, "The team
already sees this week", with Start from those shifts one tap away (the
same as Bring in → Start from Set Ups); its status line says the team sees
the roster in Set Ups until it is published. Only a week published here can
have its shifts released and picked up. On the team's Schedule page a
person's next shift is outlined in red on their week with a "Next" tag
(today's while it hasn't ended, `tsNextShift`; Tim: "just highlight or
outline the current or next shift", not the navy banner first built), and
an off day is a short quiet row. Tests:
`tests/test_schedule_sharpen.py`.

The schedule first (Tim, Dec 15 2026: "first thing i want to see is the
actual schedule"; of three mock-ups he picked A, "One toolbar"; project
files, `scheduler/declutter/`). No tiles and no "No shifts yet" banner over
the week. A computer has the title, the week, one stats line
(`sdStatsHtml`: hours, sales and productivity from `snStats`, else people)
and Publish on one row, then every tool as a toolbar row (`sdToolsList`:
Numbers, Copy last week, Bring in a schedule, Rules, Requests with its
count), then the week with the rules check on the right. A phone opens on
the week: the week stepper (which says published, N changes or draft:
`sdWeekState`), a Tools button and Publish on one row, a chip for the
rules check and one stats line (`.sd-glance`), then the schedule; the tools
are a sheet (`sdSheet.type 'tools'`). A week with no shifts shows how to
start inside its card (`sdEmptyHtml`: Copy last week, Bring in a schedule,
Add a shift, and Start from Set Ups when the team already sees this week).
A phone's week is a grid too (Tim: no bar for a shift; he picked "week
grid, tap a day for list"): a row a person ("Jordan R."), a cell a day with
the start over the end (`sdPhoneWeekHtml`, under `SD_ROOM`), nothing to
scroll sideways; a day's name opens that day as a time list grouped
Opening / Mid / Closing (`sdTimeListHtml`, `sdPartOf`). Every device opens
on the week. Tests: `tests/test_schedule_declutter.py`.

Publishing puts the week into Set Ups the one way the HotSchedules import
does: the page hands each day still to come to `wriApplyDay`
(weekly-roster-import.js; the server's `roster_days` shapes it) and saves,
so the rosters, the team's Schedule page, New Hires and the PEA-per-shift
check all read it as they always have. A day that has passed is never
rewritten. A HotSchedules import after that still overwrites those days;
the builder then says Set Ups is out of step and offers to send the
schedule again. Nobody uploads a published week a second time
in Manage (Tim, Dec 4 2026): the roster row in Uploads reads the rosters
themselves, so a published week counts, and for those who build the
schedule it says so, opens the builder (`duBuilds` in data-uploads.js) and
names the builder as where the roster last came from. Later phases, each its own change: the automatic
draft built from the numbers, Set Ups from the schedule, notifications (phase 2, the team's
requests, and phase 3's first part, the numbers, are the next two sections). English only (leadership). Tests:
`tests/test_schedule_builder.py`, `tests/test_schedule_import.py` (runs the
reader in node).

## Weekly roster upload

Manage → Uploads reads the HotSchedules Weekly Roster export (a row a
person, each day's Shift / Schedule / Job), and since Dec 13 2026 the same
week as a row a shift (Tim: the Dec 14-19 roster came as "Date, Day, Name,
HotSchedules Name, Last Name, First Name, Preferred Name, Start Time, End
Time, Hours, Notes"; `wriParseShiftList` in weekly-roster-import.js). That
layout has no Schedule or Job, so Front or Kitchen, Team Leader and In
training come from each person's latest day on the rosters of the last six
weeks, and the review says so. A name is the one roster name with their
last name and first (or preferred) name, else their first and last name as
HotSchedules has them, never the preferred name. Someone the rosters don't
know is asked FOH or BOH on the review, never guessed. Truck time can't be
told from floor time there; the file's notes show on the review. The week
comes from the file's dates. Tests: `tests/test_roster_shift_list.py`.

The review shows what the file changes (Tim, Dec 17 2026: "fix the UI on
how it displays the shifts" and "flag any differences or updates on
schedules so that I can quickly see which ones are being updated";
`wriDiff`, `wriWeekReview` in weekly-roster-import.js, "Roster review" in
theme-cfa.css, prefix `rv`): each day of the file against the roster the
hub already holds for that date, a person by name: Added (info), New hours
with the old hours under them (warn), Off (bad, struck through). On top,
the week's count of changes and which days; each day a tile with its
count; it opens on the first day that changed; Everyone / Changes on the
day. Each side is a white card of rows in start order (initials, name,
Team Leader / In training, the hours in bold, how long); from 760px a time
line from 5a to midnight shows where each shift sits. A day with nothing
held is the week's first and nothing is marked; hand-added people are kept
and never counted. Only the look: what Confirm saves is as it was. English
only (Manage). Tests: `tests/test_roster_review.py`.

## The team's requests

Phase 2 of the scheduler (Tim, Dec 3 2026: "Build it as mocked up";
`schedule_requests.py`, `static/js/schedule-requests.js`, prefix `sq`, its
look under "The team's requests" in schedule-builder.css): releasing and
picking up shifts, time off and availability, on the team's Schedule page,
answered on one list. Off for the team until a director switches it on
(Schedule Builder → Requests; `sched/requests/settings`): until then the
team's page is as it was, and only those who build the schedule see it on
their own Schedule page, to try it. Someone signed in by their own name
only: never the shared manager PIN, a signed-out device or View as.

On the Schedule page a shift of your own from tomorrow on opens a sheet to
release it (today's is a call or text to a leader, as Directors' Week says):
it stays yours, and on Set Ups, until someone is approved, and you can keep
it again. "Open shifts you can pick up" lists released shifts on the sides
you have been scheduled on in the weeks at hand (everything if you have no
shifts), not ones that overlap your own, each with the hours you would be at
that week; one person asks at a time. Time off is whole days, up to 31 a
request, with a note that asks for no medical details. Availability is a day
of the week each (any time, hours, not available), and a change waits for an
answer; the last approved one stands. All of that is the build's assumption
until Tim sets his own.

Requests (a screen of the Schedule Builder, `/schedule/build#requests`, its
count in red on the builder's header) is for those who build the schedule
(`BUILDERS`; Tim: any director, executive, admin or operator approves), and
nobody answers their own. A pick-up shows what the rules would say with the
shift handed over: only the flags the hand-over itself causes, and a day's
cover only where it got worse (`_newly`). A leader's shift picked up by a
team member is no longer a leader's (`handed`). Time off shows the shifts it
falls on, who else on that side is off, and short notice (the `notice` rule,
14 days, only marks a request; it is never refused). Approving a pick-up
changes that one shift in the published week (and in the draft where it
still matched), then the approver's page puts that day into Set Ups the way
publishing does (`sqApplyToSetUps`: `wriApplyDay` and a save); the server
never writes a roster. A schedule that changed under a release clears it.
Approving time off takes nobody off the schedule: two rules on the builder's
list read what was approved (`timeoff`, must fix: scheduled on approved time
off; `avail`, worth a look: outside their availability), so the next build
is flagged. Decline takes a reason the person sees.

Requests are folded from events, one record each under
`sched/requests/events/<id>` (`fold`: a release is open, asked, taken, kept
or void; a request is waiting, approved, declined, withdrawn or void), never
a saved-state section, so it never touches `/api/state/sync`. The server
reads only what is new after its first read, and a published week it holds
is read again only when its stamp changed (`Store.week` reads
`weeks/<monday>/meta`). An approval takes the weeks' lock, then the
requests'; keep that order. Availability days are keyed `mon` to `sat`
(Firebase turns numbered keys into a list). The weekly build can download
what is on file (`/api/schedule/requests/export`): availability in the
HotSchedules Availability Report's layout and approved time off.

Everything the team reads carries Spanish from the glossary (the Schedule
section), the toasts and what the server says when it refuses included,
keyed by their own English (`sqBoth`); the approvers' screen is English.
Not built yet: a line on Home for approvers, bringing in the HotSchedules
availability report, part-day time off, notifications. Tests:
`tests/test_schedule_requests.py`.

## The numbers

Phase 3 of the scheduler, part 1 (Tim, Dec 4 2026: "Build the numbers
first"; `schedule_numbers.py`, `static/js/schedule-numbers.js`, prefix `sn`,
its look under "The numbers" in schedule-builder.css): what a week is
forecast to sell, how those sales fall through each day, the people that
calls for every 15 minutes and the productivity the schedule comes to,
beside the schedule itself. The automatic draft (the hub laying the week
out) is part 2 and is not built: no Build button, no kept shifts, no "could
not fill"; don't add them without Tim.

A day's sales are the Forecast page's own (`fcNumbersPlan`, forecast.js),
never a second forecast. The check runs on the server, which has no sales,
so a builder's page that holds them sends each day still to come when its
figure is a dollar or more off what the week holds (`snSync`; a device with
no sales sends nothing), kept under `sched/weeks/<monday>/numbers` with last
year's same day. A day that has passed keeps the figure it was built on. A
figure typed over one on the numbers screen is for that week only (`hand`);
the Forecast page keeps its own. A day's shape is the store's 15-minute
sales export, the files Manage → Uploads already takes for Know the Numbers
(`anFileQuarter`): once a file's day is known its quarter hours, catering
left out, also go to `sched/sales15/days/<date>` for those who build the
schedule (`snKeepQuarter`, quiet when it can't), or are added on the numbers
screen, where a file whose total matches no day asks which day. A day is
spread on the average of the last four of its weekday on file
(`shape_of`); no file for a weekday, no shape, and nothing is made up. Days
are kept twelve weeks. Never a saved-state section; the server reads the
days once and after that only their stamp (`Shapes`), so keep it that way.

Two rules on the builder's list carry the numbers Tim can change (group
"The numbers"). Productivity (`prod`, worth a look): forecast sales over
the paid hours on the schedule (each shift's unpaid break off, the Break
rule's) plus the hours set aside for senior leaders, a sixth of them a day;
goal $98, floor $92, 160 senior hours a week to start (the store's build
says 160 to 180). A day under the floor is flagged with how many hours over
it is; between the floor and the goal is amber on the page, never a flag.
People for the sales (`sales_need`, good to know): every 15 minutes a side
needs the fewest the floor rules allow (`floor_need`), or more where sales
call for it, one more person for each $375 of sales an hour on Front and
$700 in the Kitchen (never more than the Kitchen holds); where the schedule
meets the floor but not that, the day and side are listed with the
person-hours short. Under the floor is the floor rule's own flag. Those two
starting numbers sit just over the busiest quarter hour of the store's
Dec 14 build ($369 and $692 a person), so on that build the rule flags
nothing, and Productivity flags the same two days its own audit lists;
keep that true of the starting numbers. The hub takes the break off a shift
of six hours; the store's build only off one longer than six, so the hub's
week runs a few paid half hours lighter. What the rules flag goes through
`schedule_api.check` (`numbers=`), so publishing asks about them like any
other rule.

On the page: `/schedule/build#numbers` (the Numbers button) is sales by day
(the figure, last year, the curve, the dayparts), people needed every 15
minutes for a side and day, how the last four weeks went (forecast against
the sales on file, planned against actual productivity, only what the hub
holds), what it reads and what is missing, the goal's three numbers, and
the days of 15-minute sales on file (a day can be taken off). On the
builder a week with a forecast shows it and its productivity in the tiles
(`snTilesHtml`), each day's sales and productivity under its name
(`snGridHead`), and a day on Front or Kitchen opens on people on against
people needed every 15 minutes, red under the fewest the rules allow and
amber short of what sales call for, with its sales and its productivity by
daypart (`snDayTop`; Know the Numbers' four dayparts, `DAYPARTS` must match
huddle_api.py's). A week with no forecast is drawn exactly as before.
English only. Tests: `tests/test_schedule_numbers.py` (the reader and what
a page sends run in node).

## Database downloads

Firebase bills what the database sends back (Dec 3 2026: 658 MB in three
days for a 3.75 MB database, on the free plan's 10 GB a month). Saves are
conditional writes sent with `print=silent` (`_set_if_unchanged_quiet` in
app.py; the library's own one downloaded the whole section back on every
save). Slow-moving reads are kept in memory: the PIN lists 5 minutes
(`AUTH_CACHE_SECONDS`), the saved state re-read every 2 hours, Our Team
profiles until saved here (`_profiles_all`); event stores read only what's
new after their first read. Every database call is counted by path
(`_fb_meter`), logged hourly as `[DOWNLOADS]` and shown in Manage → Health
("Database downloads", each saved-data row named by its section). Anything
new that polls the database reads only what changed, or keeps a copy.
The Dec 13 2026 audit (Tim: "make sure we are not getting out of control";
143 MB a day, two thirds from saves): a quiet save got no tag back, so the
next save read its whole section again. The server now learns Firebase's tag
rule (a SHA-1 of the stored value) from a read and works out the tag of what
it wrote (`_tag_rule`, `_learn_tag_rule`, `_tag_of`); no rule that matches
falls back to the library's own conditional write. The September backup
check in Uploads reads `appState` once a start (`_legacy_backup`), and the
saved state is re-read every 6 hours. Tests: `tests/test_downloads.py`.

## Render bandwidth

Render's Hobby plan includes 5 GB a month sent to the phones, then $0.15 a
GB (Dec 17 2026: it ran out on the 17th). Every open page asks
`/api/state/sync` every 30 seconds, and a zone tick or a Set Ups spot on one
phone sent every other phone and store iPad the whole section again (Set Ups
~14 KB zipped, the lists ~9 KB). Now a sync that says `deltas` gets a
section's changes since the version it holds in place of the section
(app.py "SYNC BY CHANGES": the ops `/api/state/patch` applied, kept per
section in memory, `STATE_DELTAS_KEPT`, `_state_deltas`), with a checksum of
the section as it now stands (`state_sum`, `stateSum` in state-patch.js, the
same canon both sides). The page puts them on `stateBase` and checks the sum
(`stateTakeDeltas` in storage.js); a miss, or a version the changes don't
lead on from (a whole save, a re-read, the trim, a restart), gets the whole
section as before. Never for a team device's waste (cut to two days) or a
locked-out phone. What the server sends is counted by kind of reply as it
goes out, about (`_out_meter`, zipped size plus headers), logged hourly as
`[SENT]` and shown in Manage → Health ("Data sent to phones", and "Sent" day
by day). Anything new that polls sends only what changed. Tests:
`tests/test_sync_deltas.py`.

The page's own files are kept on the device (Dec 18 2026: Health's first
day counted 165 MB of scripts and styles, 17,713 calls over 147 page loads,
about 120 files every open, although each is stamped and sent "keep for a
year"; the phones, above all the Home screen app, weren't keeping them). A
service worker (`static/sw.js`, served at `/sw.js` by app.py
`service_worker`, registered by storage.js `hubFilesKeep` three seconds
after load) answers only a GET of `/static/…?v=` from its own cache, and
keeps a file only when the server marked it `immutable` (the stamp is that
file's own), so a kept file is never stale; a new stamp puts out the old
one. The page, every `/api/` call and unstamped files go to the network as
before, and a failure falls back to it. Off: `HUB_SW=off` on Render sends a
worker that empties its cache and unregisters; `?nosw` does it on one
device. Tests: `tests/test_files_kept.py`.

The page itself is never kept (Dec 24 2026: an iPhone's Safari kept
reopening Set Ups from a copy of the page six days old without asking, and
the old page ran the day's scripts, which broke on boxes it doesn't have):
it is sent `no-store`, with no 304 (about 25 KB a load). A copy already kept
reloads itself once: the page carries its tag (`hub-page`, app.py
`_page_tag`), `/api/state/load` answers with the tag of the page now
(`page`), and `hubOldCopy` in storage.js compares them on the first load
only, before any saved data is used, asks for the page first (offline or
mid-deploy it stays put), at most once in 3 minutes, else a bar with Reload.
Health lists it as "Opened an old copy of the page". A fix meant for an old
page goes in a file that has changed since: it runs its kept copy of one
that hasn't. Tests: `tests/test_old_copy.py`.

## Health download

Manage → Health has Download beside Refresh (Tim, Dec 17 2026: "a way to
download the information from the health tab so i can just easily upload
here to give you updates"): one text file, `ops-hub-health-<date>.txt`
(`hhReportText`, `hhDownload` in hub-health.js), the page in words (saves,
opening, what the team opens, slowest tabs, frozen pages, data sent,
database downloads, day by day) then every count as `/api/health` and
`/api/health/stuck` sent it, as JSON. The same read, nothing new kept, no
names. A touch screen gets the share sheet (Save to Files, or straight into
the Claude app); a computer saves the file. Tests: Download in
`tests/test_hub_health.py`.

## Scheduled audit

Claude audits the hub on a schedule (Tim, Dec 19 2026: "a schedule of
auditing the website. Without ... having to manually upload ... downloads
from the website"; he picked a Claude audit over the hub emailing a
report). `/api/audit` (app.py, "AUDIT FEED") sends what Manage → Health
reads, `_health_week()` and `_stuck_recent()`, plus today's Set Ups as
one count of spots filled (`setUpsToday`, for when Require sign-in closes
the state calls to a signed-out reader): counts only, no names, nothing
written. It is off unless `AUDIT_TOKEN` (32+ characters, never the
briefing feeds' key) is set on Render; a wrong key is "not found", with
the feeds' guess limit. The run is `node tools/audit/audit.js` (`--quick`
for Home alone; `--main <sha>`, `--out <dir>`): the feed, the live build
against main, today's Set Ups, and the pages signed out on a phone, an
iPad and a computer, then what needs someone as FLAGS (refused saves, slow
opens, frozen pages, Render and Firebase on pace past 80% of their plans,
page errors). The key reaches the run as a Claude network secret for the
live host, never in the repository. Tests: `tests/test_audit_feed.py`.

## Frozen pages

Tim's iPad (the Home screen app) stopped taking taps while it still
scrolled, on Dec 7 2026 at 11 PM on Manage → Levelset and on Dec 8 at 9:21
AM on Profiles as a deploy restarted the server, and a load at 9:24 came up
bare (no styles); only closing the app brought it back. It couldn't be made
to happen elsewhere, so the page watches for it (`static/js/stuck-check.js`,
the first script, and the one-line `hubLoadFails` watcher at the top of the
page, before any of the hub's files). A page that didn't load whole (a hub
file failed or came back as an error page, the styles never applied, or
`activateView` / `launchShowTab` / `stateRerender` / `saveState` missing)
reloads itself once, not again within 3 minutes, then says "Part of the hub
didn't load" with a Reload. Three taps on buttons that never become clicks
show "Taps aren't getting through" with a Reload that answers the touch
itself, not a click. Each case, plus scrolling with no touch, seconds of
busy code, a page that ended frozen, and script errors, sends a note with no
names to `/api/health/stuck` (one record each under `healthStuck/`, 30
days, 30 an hour from one address, open signed out); Manage → Health lists
the week under Frozen pages (its own read, so the week stays one read).
Busy is timed on the page's own clock (Dec 18 2026: of 42 "busy" notes
in a day, nearly all on Set Ups, the ones with a time were phones locked on
the page and picked up minutes later, iOS waking the page's timer before it
says the page is visible; `performance.now` stops while it sleeps, the wall
clock doesn't): a gap the page's clock didn't see, or one over two minutes,
is a sleep, never sent (`ASLEEP_SLACK_MS`, `STALL_MAX_MS`); a note says
`clock: 'awake'`, and Health leaves out older ones without it, in one line.
Tests: `tests/test_stuck_check.py`.

## Deploying

Merging to `main` deploys to Render and restarts the server for about a
minute. The team runs the store on this app from their phones, so a bad
deploy stops service. These rules come from Oct 12, 2026, when four
mid-shift merges and a retired setting still stored on the server left
every phone unable to save for a day (PRs #148, #149).

- **Never merge during service hours**: roughly 6am–10pm Central Mon–Thu, and
  6am–11pm Fri and Sat (the store closes at 11pm on Friday and Saturday; Tim,
  Oct 23, 2026). Default to after close. If something can't wait, say so and let Tim
  decide; never assume.
- **One merge a day, Mon–Sat.** Batch ready PRs into a single merge window so the
  server restarts once, and tell Tim the time it went live so everyone can
  reload once before the next shift.
- **Sundays are open** (the store is closed; Tim, Oct 18, 2026): merging is
  fine, more than once if needed. Still batch PRs that are ready together,
  since leaders may be filling in Monday's Set Ups and each deploy briefly
  risks a save landing on the old server. Do the full live check after every
  merge.
- **Tests are not the deploy check.** After every merge, watch
  `/api/state/sync` until its `build` matches the merge commit, then load
  the live site headlessly as a team device (Playwright is installed) and
  confirm: its first save, if any, is not refused; today's Set Ups
  (`posAssignments` for today) are intact on the server. Not done until
  that passes.
- **If the live `build` is older than main** (Dec 2 2026: Render went back
  to #351's build after #353 was live, and New Hires showed 0 hours again),
  the code is fine and Render is serving a stale deploy: Render's Manual
  Deploy → Deploy latest commit, or a new merge, puts main back live.
- **Before renaming or removing a saved setting** (a key in `STATE_SECTIONS`),
  read what the live server actually stores (`POST /api/state/sync` with
  `{"versions": {}}` is read-only) and plan for the old value still being
  there. Retired keys are tolerated on save (app.py, `state_patch`), but a
  change that depends on their absence still needs checking.
- **A failed save must retry** (storage.js `saveState`), never be dropped;
  keep that when touching the save path.
- **A change to saving, syncing or Set Ups passes the shift simulator first**:
  `node tools/shift_sim/sim.js all 5` must print PASS (several phones, a
  flaky and slow database, lost signal, a deploy overlap, reloads, a restart;
  tools/shift_sim/README.md).
