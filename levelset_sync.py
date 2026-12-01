"""PEA ratings straight from Levelset, instead of a PDF export.

Levelset's public Positional Excellence scorecard (the share link a manager
makes in Levelset) loads its numbers from /api/ratings?token=… — the same
data as the PDF. This fetches it for FOH and BOH and returns the ratings in
the shape pea_parser.parse_pea_pdf gives the page, so the page merges them
the same way (ratings already saved are skipped).

The token is the code at the end of the share link. It is read from the
LEVELSET_PEA_TOKEN environment variable (Render → Environment), never from the
page: anyone who has it can see every rating. This isn't a documented
Levelset API, so it can change without notice — the PDF upload stays as the
backup.
"""
from datetime import datetime, timezone
import os
import re
import time
from zoneinfo import ZoneInfo

import requests

LEVELSET_URL = 'https://app.levelset.io/api/ratings'
LABELS_URL = 'https://app.levelset.io/api/position-labels'
LABELS_TTL = 24 * 60 * 60           # category names rarely change
TOKEN_ENV = 'LEVELSET_PEA_TOKEN'
AREAS = ('FOH', 'BOH')
WINDOW = '90d'            # Levelset offers '90d' or 'mtd'
WINDOW_DAYS = 90
STORE_TZ = ZoneInfo('America/Chicago')   # PDF times are store-local
TIMEOUT = 25
TOKEN_RE = re.compile(r'^[A-Za-z0-9_-]{6,64}$')

# Levelset names some rating types per side ("3H Week FOH", "Team Lead BOH");
# the PDF (and the app) use the plain name.
_SIDE_SUFFIX = re.compile(r'\s+(FOH|BOH)$')


class LevelsetError(Exception):
    pass


def configured_token():
    token = (os.environ.get(TOKEN_ENV) or '').strip()
    # Accept the whole share link too.
    m = re.search(r'/positional-excellence/([A-Za-z0-9_-]+)', token)
    if m:
        token = m.group(1)
    return token if TOKEN_RE.match(token) else ''


def _position(name):
    return _SIDE_SUFFIX.sub('', str(name or '').strip())


def _local_minute(created_at):
    """'2026-09-26T22:30:12.345+00:00' → '2026-09-26T17:30' (store time)."""
    text = str(created_at or '').strip().replace('Z', '+00:00')
    # Python 3.11 reads up to 6 fraction digits; trim anything longer.
    text = re.sub(r'(\.\d{6})\d+', r'\1', text)
    try:
        when = datetime.fromisoformat(text)
    except ValueError:
        return None
    if when.tzinfo is None:
        when = when.replace(tzinfo=timezone.utc)
    return when.astimezone(STORE_TZ).strftime('%Y-%m-%dT%H:%M')


def _score(value):
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    return v if 0 < v <= 5 else None


def _role(rating, employee):
    for source in (rating.get('employee'), employee):
        if isinstance(source, dict):
            for key in ('role', 'role_name', 'job_title'):
                if isinstance(source.get(key), str) and source[key].strip():
                    return source[key].strip()
    return ''


def normalize(people):
    """Levelset's per-person list → [{at, employee, role, leader, position,
    criteria, overall}], plus how many ratings Levelset says it has."""
    ratings, expected = [], 0
    for person in people or []:
        if not isinstance(person, dict):
            continue
        if isinstance(person.get('total_count_90d'), int):
            expected += person['total_count_90d']
        for r in person.get('recent_ratings') or []:
            if not isinstance(r, dict):
                continue
            at = _local_minute(r.get('created_at'))
            criteria = [_score(r.get(f'rating_{i}')) for i in range(1, 6)]
            employee = str(r.get('employee_name') or person.get('employee_name') or '').strip()
            position = _position(r.get('position'))
            if not at or not employee or not position or None in criteria:
                continue
            overall = _score(r.get('rating_avg'))
            if overall is None:
                overall = round(sum(criteria) / 5, 2)
            ratings.append({
                'at': at,
                'employee': employee,
                'role': _role(r, person),
                'leader': str(r.get('rater_name') or '').strip(),
                'position': position,
                'criteria': criteria,
                'overall': round(overall, 2),
            })
    return ratings, expected


# Where a rating's note might be. The share link's data has carried 'notes';
# the others are names Levelset could use instead.
NOTE_FIELDS = ('notes', 'note', 'comments', 'comment', 'feedback')
_NOTE_LIKE = re.compile(r'note|comment|feedback|remark', re.I)


def _note_text(r):
    for key in NOTE_FIELDS:
        v = r.get(key)
        if isinstance(v, str) and v.strip():
            return v.strip()
    return ''


def note_fields(people):
    """What Levelset sent that could hold a note, without any of the text:
    {'keys': every field name on the ratings, 'noteLike': {field: how many
    ratings had it filled}}. For telling "no notes written" from "notes under
    another name" or "the share link leaves them out"."""
    keys, filled = set(), {}
    for person in people or []:
        for r in (person.get('recent_ratings') or []) if isinstance(person, dict) else []:
            if not isinstance(r, dict):
                continue
            keys |= set(map(str, r.keys()))
            for k, v in r.items():
                if _NOTE_LIKE.search(str(k)):
                    filled[str(k)] = filled.get(str(k), 0) + (1 if (isinstance(v, str) and v.strip()) or (v not in (None, '', [], {}) and not isinstance(v, str)) else 0)
    return {'keys': sorted(keys)[:60], 'noteLike': filled}


def notes_of(people):
    """The notes raters wrote on their PEAs: [{id, at, employee, position,
    leader, overall, text}], newest Levelset sends. Only ratings with a note.
    These never go to the page with the ratings: the server keeps them for
    directors (app.py, /api/pea/notes)."""
    out = []
    for person in people or []:
        if not isinstance(person, dict):
            continue
        for r in person.get('recent_ratings') or []:
            if not isinstance(r, dict):
                continue
            text = _note_text(r)
            at = _local_minute(r.get('created_at'))
            employee = str(r.get('employee_name') or person.get('employee_name') or '').strip()
            if not text or not at or not employee:
                continue
            overall = _score(r.get('rating_avg'))
            out.append({
                'id': str(r.get('id') or ''),
                'at': at,
                'employee': employee,
                'position': _position(r.get('position')),
                'leader': str(r.get('rater_name') or '').strip(),
                'overall': round(overall, 2) if overall is not None else None,
                'text': text[:4000],
            })
    return out


# {share code: (fetched at, {position: [five names]})}
_labels_cache = {}


def fetch_labels(token, positions, get=requests.get):
    """The five category names for each position ({position: [5 names]}), as
    Levelset shows them on a rating. Optional: a failure just leaves them out."""
    cached = _labels_cache.get(token)
    if cached and time.time() - cached[0] < LABELS_TTL and set(map(_position, positions)) <= set(cached[1]):
        return cached[1]
    labels = dict(cached[1]) if cached else {}
    for raw in sorted(positions):
        try:
            res = get(LABELS_URL, params={'token': token, 'position': raw}, timeout=8, headers={'Accept': 'application/json'})
            body = res.json() if res.status_code == 200 else {}
        except (requests.RequestException, ValueError):
            continue
        row = body.get('labels') if isinstance(body, dict) else None
        if not isinstance(row, dict):
            continue
        names = [str(row.get(f'label_{i}') or '').strip() for i in range(1, 6)]
        if all(names):
            labels[_position(raw)] = names
    _labels_cache[token] = (time.time(), labels)
    return labels


def fetch_area(token, area, get=requests.get):
    """Levelset's per-person list for one side (FOH or BOH), last 90 days."""
    try:
        res = get(LEVELSET_URL, params={'token': token, 'area': area, 'window': WINDOW, 'tab': 'overview'},
                  timeout=TIMEOUT, headers={'Accept': 'application/json'})
    except requests.RequestException as e:
        raise LevelsetError(f'Couldn’t reach Levelset ({type(e).__name__}).')
    if res.status_code in (401, 403, 404):
        raise LevelsetError('Levelset refused the share code — make a new share link in Levelset and update it.')
    if res.status_code != 200:
        raise LevelsetError(f'Levelset answered {res.status_code} for {area}.')
    try:
        body = res.json()
    except ValueError:
        raise LevelsetError('Levelset sent something that isn’t ratings data — its page may have changed.')
    if not isinstance(body, dict) or not body.get('success') or not isinstance(body.get('data'), list):
        raise LevelsetError('Levelset’s ratings data looks different than expected — use the PDF upload for now.')
    return body['data']


def fetch_ratings(token, get=requests.get):
    """Both sides' ratings for the last 90 days, as the page expects them,
    plus the raters' notes under 'notes' (for the server only)."""
    if not token:
        raise LevelsetError('No Levelset share code is set up yet.')
    ratings, notes, per_area, warnings, raw_positions = [], [], {}, [], set()
    fields = {'keys': set(), 'noteLike': {}}
    for area in AREAS:
        body = {'data': fetch_area(token, area, get=get)}
        found, expected = normalize(body['data'])
        raw_positions |= {str(r['position']).strip() for p in body['data'] if isinstance(p, dict)
                          for r in p.get('recent_ratings') or [] if isinstance(r, dict) and r.get('position')}
        ratings += found
        notes += notes_of(body['data'])
        seen = note_fields(body['data'])
        fields['keys'] |= set(seen['keys'])
        for k, n in seen['noteLike'].items():
            fields['noteLike'][k] = fields['noteLike'].get(k, 0) + n
        per_area[area] = {'people': len(body['data']), 'ratings': len(found), 'expected': expected}
        if expected and len(found) < expected:
            warnings.append(f'Levelset listed {expected} {area} ratings from the last 90 days but sent {len(found)} — '
                            f'if a score looks off, upload the {area} PDF for those dates.')
    today = datetime.now(STORE_TZ).date()
    start = today.fromordinal(today.toordinal() - (WINDOW_DAYS - 1))
    # Each side Levelset answered for counts as checked for the whole window
    # (the Coverage Check stops asking for PDFs for it); ratings it listed but
    # didn't send are still called out in the warnings.
    complete = [a for a in AREAS if a in per_area]
    return {
        'ratings': ratings,
        'labels': fetch_labels(token, raw_positions, get=get),
        'summary': {'rangeStart': start.isoformat(), 'rangeEnd': today.isoformat(), 'areas': complete, 'perArea': per_area,
                    # Counts and field names only: the notes themselves stay on the server.
                    'notes': {'found': len(notes), 'noteLike': fields['noteLike'], 'keys': sorted(fields['keys'])[:60]}},
        'warnings': warnings,
        'notes': notes,      # app.py takes these out before replying
    }
