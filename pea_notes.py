"""Latest notes: the PEAs raters wrote a note on, newest first, for Trainers
and up (Tim, Dec 13 2026: the deep dive goes in Levelset's notes box, "one
submission of the PEA", in place of posting it again on the chat; "no on
team members viewing notes, but fellow trainers should be able to read
notes submitted").

Nothing is kept here: the notes are the ones the hub already reads from
Levelset (its live read, else `levelsetNotes`, app.py) and the step scores
are Levelset's live ratings. A reader never sees the notes written about
themselves (the rule My PEAs keeps, app.py `/api/pea/history`).
"""
from datetime import date, timedelta

import pea_mine

DAYS = 14        # how far back the list goes
LIMIT = 80       # most notes sent at once
TEXT_MAX = 4000  # levelset_sync.notes_of keeps this much


def _minute(at):
    return str(at or '')[:16]


def latest(notes, live=(), today=None, reader=None, team=None, labels=None, aliases=None,
           days=DAYS, limit=LIMIT):
    """[{at, employee, position, rater, overall, steps, labels, text}], newest
    first. `notes` may repeat (Levelset's live read plus the saved copy): one
    a minute, person, position and rater. `reader` is the reader's own name
    (their own notes are left out). `team` is the set of Levelset names on the
    team today (pea_mine.on_team), or None to hide nobody. `live` gives the
    five step scores where the rating is in Levelset's last 90 days."""
    today = today or date.today()
    since = (today - timedelta(days=days - 1)).isoformat()
    labels = labels if isinstance(labels, dict) else {}
    pool = sorted({n.get('employee') for n in notes or () if isinstance(n, dict) and isinstance(n.get('employee'), str)})
    own = pea_mine.match_name(reader, pool, aliases or {}) if reader else None

    steps_of = {}
    for r in live or ():
        if not isinstance(r, dict):
            continue
        crit = r.get('criteria')
        if isinstance(crit, list) and len(crit) == 5:
            steps_of.setdefault((_minute(r.get('at')), r.get('employee'), r.get('position')), (crit, r.get('overall'), r.get('leader')))

    out, seen = [], set()
    for n in notes or ():
        if not isinstance(n, dict):
            continue
        text = str(n.get('text') or '').strip()
        who, pos, at = n.get('employee'), n.get('position'), str(n.get('at') or '')
        if not text or not isinstance(who, str) or not who or not pos or at[:10] < since:
            continue
        if own and who == own:
            continue
        if team is not None and who not in team:
            continue
        rater = str(n.get('leader') or '').strip()
        key = (_minute(at), who, pos, rater)
        if key in seen:
            continue
        seen.add(key)
        found = steps_of.get((_minute(at), who, pos))
        overall = n.get('overall')
        if overall is None and found:
            overall = found[1]
        item = {'at': at, 'employee': who, 'position': pos, 'rater': rater or (found[2] if found else '') or '',
                'overall': round(float(overall), 2) if isinstance(overall, (int, float)) else None,
                'steps': [round(float(s), 2) for s in found[0]] if found else None,
                'labels': labels.get(pos) if isinstance(labels.get(pos), list) and len(labels.get(pos)) == 5 else None,
                'text': text[:TEXT_MAX]}
        out.append(item)
    out.sort(key=lambda i: i['at'], reverse=True)
    return out[:limit]
