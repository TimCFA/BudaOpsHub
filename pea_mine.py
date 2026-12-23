"""A team member's own PEA scores (Tim, Oct 28 2026), for their Right Now
card on Home. The ratings are private (the 'pea' section never reaches a
team PIN), so the server works out one person's scores and hands back only
those: per position, the average of the latest four overall ratings and its
tier, how many ratings, and the last date. Never another person's, never a
rater's name, never notes.

The name on the PIN list is matched to the Levelset name the way the hub
matches them (static/js/pea-ratings.js peaMatchInfo / peaNameMatches): a
link a manager made in Name Matching first, then the same name, then the
loose match (nicknames, a letter off, a missing second last name) when it
finds exactly one. tests/test_my_pea.py runs both on the same names.
"""
import math
import re
import unicodedata

RECENT = 4                       # pea-ratings.js PEA_RECENT_RATINGS
NOT_IN_LEVELSET = '__none__'     # pea-ratings.js PEA_NOT_IN_LEVELSET
TIERS = (('crushing', 'Crushing It', 2.75), ('rise', 'On the Rise', 1.75), ('notyet', 'Not Yet', 0))


def roster_key(name):
    return re.sub(r'\s+', ' ', str(name or '').strip().lower())


def _tokens(name):
    n = str(name or '')
    parts = n.split(',')
    if len(parts) == 2:
        n = parts[1] + ' ' + parts[0]
    n = ''.join(c for c in unicodedata.normalize('NFD', n) if not unicodedata.combining(c)).lower()
    n = re.sub(r"[^a-z\s()'-]", ' ', n)
    n = re.sub(r"['-]", ' ', n)
    return [t for t in n.split() if t]


def _forms(name):
    tokens = _tokens(name)
    nicks = [t[1:-1] for t in tokens if re.fullmatch(r'\(.*\)', t)]
    plain = [t.replace('(', '').replace(')', '') for t in tokens if not re.fullmatch(r'\(.*\)', t)]
    first = plain[0] if plain else ''
    return {'first': first, 'firsts': [x for x in [first] + nicks if x], 'rest': plain[1:], 'all': plain}


def _one_edit_apart(a, b):
    if a == b:
        return True
    if abs(len(a) - len(b)) > 1:
        return False
    i = j = edits = 0
    while i < len(a) and j < len(b):
        if a[i] == b[j]:
            i += 1
            j += 1
            continue
        edits += 1
        if edits > 1:
            return False
        if len(a) > len(b):
            i += 1
        elif len(b) > len(a):
            j += 1
        else:
            i += 1
            j += 1
    return edits + (len(a) - i) + (len(b) - j) <= 1


def name_matches(roster_name, pea_name):
    r, p = _forms(roster_name), _forms(pea_name)
    if not r['first'] or not p['first']:
        return False
    if ' '.join(r['all']) == ' '.join(p['all']):
        return True
    same_first = (r['first'] in p['firsts'] or p['first'] in r['firsts']
                  or (len(r['first']) >= 4 and len(p['first']) >= 4 and _one_edit_apart(r['first'], p['first'])))
    if not same_first or not r['rest'] or not p['rest']:
        return False

    def within(xs, ys):
        return all(any(y[0] == t for y in ys) if len(t) == 1 else t in ys for t in xs)
    return within(r['rest'], p['rest']) or within(p['rest'], r['rest']) or r['rest'][-1] == p['rest'][-1]


def match_name(roster_name, pea_names, aliases):
    """The Levelset name for a roster name, or None."""
    linked = (aliases or {}).get(roster_key(roster_name))
    if linked == NOT_IN_LEVELSET:
        return None
    if linked and linked in pea_names:
        return linked
    exact = next((n for n in pea_names if roster_key(n) == roster_key(roster_name)), None)
    hits = [exact] if exact else [n for n in pea_names if name_matches(roster_name, n)]
    return hits[0] if len(hits) == 1 else None


def on_team(pea_names, team_names, aliases=None):
    """The Levelset names that are someone on the team today (Tim, Dec 7
    2026: Levelset and the PEAs listed people "that have long since left";
    "We can pair it from our profile list, that should be an exhaustive
    list"). `team_names` is the Profiles list (the clock-in PIN list and the
    Directors). A team name a leader linked by hand in Manage pairs with that
    Levelset name only; one marked not in Levelset with none; any other
    pairs with every Levelset name the hub's matcher fits to it, so a name
    that could be two people keeps both rather than hiding someone on the
    team. None when there is no team list to pair with: then nobody is
    hidden. Their ratings stay where they are; this only says who to list."""
    team = [str(t or '').strip() for t in team_names or () if str(t or '').strip()]
    if not team:
        return None
    names = {n for n in pea_names or () if isinstance(n, str) and n.strip()}
    aliases = aliases if isinstance(aliases, dict) else {}
    out = set()
    for t in team:
        linked = aliases.get(roster_key(t))
        if linked == NOT_IN_LEVELSET:
            continue
        if linked:
            out.update(n for n in names if n == linked or roster_key(n) == roster_key(t))
            continue
        out.update(n for n in names if roster_key(n) == roster_key(t) or name_matches(t, n))
    return out


def tier_for(avg):
    rounded = math.floor(avg * 100 + 0.5) / 100     # Math.round, as pea-ratings.js peaTierFor
    return next(t for t in TIERS if rounded >= t[2])


def scores_for(pea, roster_name):
    """{'name': Levelset name or None, 'positions': [...] best first}."""
    pea = pea if isinstance(pea, dict) else {}
    ratings = pea.get('peaRatings') if isinstance(pea.get('peaRatings'), dict) else {}
    names = ratings.get('names') if isinstance(ratings.get('names'), list) else []
    positions = ratings.get('positions') if isinstance(ratings.get('positions'), list) else []
    rows = ratings.get('rows') if isinstance(ratings.get('rows'), list) else []
    aliases = pea.get('peaNameAliases') if isinstance(pea.get('peaNameAliases'), dict) else {}
    who = match_name(roster_name, [n for n in names if isinstance(n, str)], aliases)
    if not who:
        return {'name': None, 'positions': []}
    by_pos = {}
    for r in rows:
        try:
            if names[r[1]] != who:
                continue
            pos, overall, at = positions[r[4]], float(r[10]), str(r[0])
        except (IndexError, TypeError, ValueError, KeyError):
            continue
        if pos:
            by_pos.setdefault(pos, []).append((at, overall))
    out = []
    for pos, list_ in by_pos.items():
        list_.sort(key=lambda x: x[0], reverse=True)
        recent = list_[:RECENT]
        avg = sum(o for _, o in recent) / len(recent)
        key, label, _ = tier_for(avg)
        out.append({'position': pos, 'avg': round(avg, 2), 'n': len(recent), 'total': len(list_),
                    'last': list_[0][0][:10], 'tier': key, 'tierLabel': label})
    out.sort(key=lambda x: (-x['avg'], x['position']))
    return {'name': who, 'positions': out}


def ratings_for(pea, roster_name, with_rater=False):
    """Every rating of one person: [(iso date-time, position, overall)],
    oldest first, and who gave it when with_rater. For New Hires
    (trainee_hours.py)."""
    pea = pea if isinstance(pea, dict) else {}
    ratings = pea.get('peaRatings') if isinstance(pea.get('peaRatings'), dict) else {}
    names = ratings.get('names') if isinstance(ratings.get('names'), list) else []
    positions = ratings.get('positions') if isinstance(ratings.get('positions'), list) else []
    rows = ratings.get('rows') if isinstance(ratings.get('rows'), list) else []
    aliases = pea.get('peaNameAliases') if isinstance(pea.get('peaNameAliases'), dict) else {}
    who = match_name(roster_name, [n for n in names if isinstance(n, str)], aliases)
    if not who:
        return []
    out = []
    for r in rows:
        try:
            if names[r[1]] != who:
                continue
            row = (str(r[0]), positions[r[4]], float(r[10]))
            if with_rater:
                rater = names[r[3]] if isinstance(r[3], int) and 0 <= r[3] < len(names) else ''
                row += (rater if isinstance(rater, str) else '',)
            out.append(row)
        except (IndexError, TypeError, ValueError, KeyError):
            continue
    return sorted((x for x in out if x[1]), key=lambda x: x[0])


# ----- What a Team Lead sees in Set Ups (Tim, Nov 22 2026) -----
#
# A Team Lead placing someone sees that person's score at the position. The
# ratings stay private: the lead's phone gets a copy cut down to what Set Ups
# reads, held in memory only (pea-ratings.js peaLead), never the saved 'pea'
# section. Cut out: who gave each rating, and every rating of someone whose
# latest Levelset role is a leader's (a lead doesn't see another lead's
# scores, nor a director's). Same shape as peaRatings, so the page reads it
# the same way.
LEADER_ROLE = re.compile(r'lead|director|manager|operator|admin', re.I)


def team_view(pea):
    """{'peaRatings': {...}, 'peaNameAliases': {...}} for the Team and Raters
    boards on the PEAs page (Tim, Dec 4 2026, "Team Leads and up"): every
    rating with its rater, leaders' included (everyone sees every score and
    rater on Levelset's own board already, Dec 2 2026). Ratings only: no
    upload log, and no notes of any kind, which live elsewhere (the people
    section and /api/pea/notes) and stay with directors."""
    pea = pea if isinstance(pea, dict) else {}
    ratings = pea.get('peaRatings') if isinstance(pea.get('peaRatings'), dict) else {}
    lst = lambda k: ratings.get(k) if isinstance(ratings.get(k), list) else []
    dct = lambda k: ratings.get(k) if isinstance(ratings.get(k), dict) else {}
    aliases = pea.get('peaNameAliases') if isinstance(pea.get('peaNameAliases'), dict) else {}
    return {'peaRatings': {'names': lst('names'), 'positions': lst('positions'), 'roles': lst('roles'), 'rows': lst('rows'),
                           'uploads': [], 'coverage': dct('coverage'), 'labels': dct('labels')},
            'peaNameAliases': aliases}


def lead_view(pea):
    """{'peaRatings': {...}, 'peaNameAliases': {...}} for a Team Lead."""
    pea = pea if isinstance(pea, dict) else {}
    ratings = pea.get('peaRatings') if isinstance(pea.get('peaRatings'), dict) else {}
    lst = lambda k: ratings.get(k) if isinstance(ratings.get(k), list) else []
    names, positions, roles, rows = lst('names'), lst('positions'), lst('roles'), lst('rows')
    aliases = pea.get('peaNameAliases') if isinstance(pea.get('peaNameAliases'), dict) else {}

    good, latest = [], {}                      # rows that read cleanly; name index -> (at, role) of the latest
    for r in rows:
        try:
            at, who, role = str(r[0]), names[r[1]], roles[r[2]] if 0 <= r[2] < len(roles) else ''
            if not isinstance(who, str) or not who or r[1] < 0 or not positions[r[4]] or r[4] < 0 or len(r) < 11:
                continue
        except (IndexError, TypeError):
            continue
        good.append(r)
        if r[1] not in latest or at >= latest[r[1]][0]:
            latest[r[1]] = (at, str(role or ''))
    shown = {i for i, (_, role) in latest.items() if not LEADER_ROLE.search(role)}

    out_names, index = [], {}
    out_rows = []
    for r in good:
        if r[1] not in shown:
            continue
        if r[1] not in index:
            index[r[1]] = len(out_names)
            out_names.append(names[r[1]])
        out_rows.append([r[0], index[r[1]], r[2], -1, r[4]] + list(r[5:11]))     # -1: no rater
    kept = set(out_names)
    coverage = ratings.get('coverage') if isinstance(ratings.get('coverage'), dict) else {}
    labels = ratings.get('labels') if isinstance(ratings.get('labels'), dict) else {}
    return {'peaRatings': {'names': out_names, 'positions': positions, 'roles': roles, 'rows': out_rows,
                           'uploads': [], 'coverage': coverage, 'labels': labels},
            'peaNameAliases': {k: v for k, v in aliases.items() if v == NOT_IN_LEVELSET or v in kept}}


# ----- My PEAs: one person's every rating (Tim, Dec 13 2026) -----
#
# "Do we have functionality for team members to deep dive on all their own
# personal PEAs?" Each rating with its date, position, overall, the five
# step scores and who gave it. The note goes along only when the server
# says the one asking may read it (app.py /api/pea/history: Trainers and up,
# never on their own ratings). Saved ratings first, then what Levelset's
# live read holds that the last sync hasn't brought in yet.
HISTORY_MAX = 300


def _minute(at):
    return str(at or '')[:16]


def history_for(pea, roster_name, live=(), notes=()):
    """{'name': Levelset name or None, 'ratings': [...] newest first,
    'labels': {position: [five step names]}}. Each rating: {at, position,
    overall, steps: [5], rater} and 'note' when one is handed in."""
    pea = pea if isinstance(pea, dict) else {}
    ratings = pea.get('peaRatings') if isinstance(pea.get('peaRatings'), dict) else {}
    names = ratings.get('names') if isinstance(ratings.get('names'), list) else []
    positions = ratings.get('positions') if isinstance(ratings.get('positions'), list) else []
    rows = ratings.get('rows') if isinstance(ratings.get('rows'), list) else []
    labels = ratings.get('labels') if isinstance(ratings.get('labels'), dict) else {}
    aliases = pea.get('peaNameAliases') if isinstance(pea.get('peaNameAliases'), dict) else {}
    live = [r for r in (live or ()) if isinstance(r, dict)]
    pool = sorted({n for n in names if isinstance(n, str) and n} | {r.get('employee') for r in live if isinstance(r.get('employee'), str) and r.get('employee')})
    who = match_name(roster_name, pool, aliases)
    if not who:
        return {'name': None, 'ratings': [], 'labels': {}}

    out, seen = [], set()

    def add(at, pos, steps, overall, rater):
        key = (_minute(at), pos, rater)
        if key in seen:
            return
        seen.add(key)
        out.append({'at': str(at), 'position': pos, 'overall': round(float(overall), 2),
                    'steps': [round(float(s), 2) for s in steps], 'rater': rater})

    for r in rows:
        try:
            if names[r[1]] != who or r[4] < 0:
                continue
            pos = positions[r[4]]
            rater = names[r[3]] if isinstance(r[3], int) and 0 <= r[3] < len(names) else ''
            steps = list(r[5:10])
            if not pos or len(steps) != 5:
                continue
            add(r[0], pos, steps, r[10], rater if isinstance(rater, str) else '')
        except (IndexError, TypeError, ValueError):
            continue
    for r in live:
        try:
            if r.get('employee') != who or not r.get('position') or len(r.get('criteria') or []) != 5:
                continue
            add(r['at'], r['position'], r['criteria'], r['overall'], str(r.get('leader') or ''))
        except (KeyError, TypeError, ValueError):
            continue

    # A note goes on its rating: the same minute and position, the same rater
    # where the note names one; else the same day.
    by_minute, by_day = {}, {}
    for n in notes or ():
        if not isinstance(n, dict) or n.get('employee') != who or not str(n.get('text') or '').strip():
            continue
        rec = {'lead': str(n.get('leader') or ''), 'text': str(n['text']).strip(), 'used': False}
        by_minute.setdefault((_minute(n.get('at')), n.get('position')), []).append(rec)
        by_day.setdefault((str(n.get('at') or '')[:10], n.get('position')), []).append(rec)
    fits = lambda rec, r: not rec['used'] and (not rec['lead'] or not r['rater'] or rec['lead'] == r['rater'])
    for look in (lambda r: by_minute.get((_minute(r['at']), r['position'])), lambda r: by_day.get((r['at'][:10], r['position']))):
        for r in out:
            if 'note' in r:
                continue
            rec = next((x for x in look(r) or () if fits(x, r)), None)
            if rec:
                rec['used'] = True
                r['note'] = rec['text']

    out.sort(key=lambda r: r['at'], reverse=True)
    out = out[:HISTORY_MAX]
    shown = {r['position'] for r in out}
    return {'name': who, 'ratings': out,
            'labels': {p: [str(x) for x in v] for p, v in labels.items() if p in shown and isinstance(v, list) and len(v) == 5}}
