from datetime import date, datetime, timedelta, timezone
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import base64
import gzip
import hashlib
from html import escape as _html_escape
import hmac
import ipaddress
import json
import os
import re
import secrets
import threading
import time
import unicodedata

from flask import Flask, Response, g as _this_call, request, jsonify, send_file, session, redirect
from flask_cors import CORS
from werkzeug.security import generate_password_hash, check_password_hash
import firebase_admin
import firebase_admin.exceptions
from firebase_admin import credentials, db
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token

from pea_parser import parse_pea_pdf, PeaParseError
from pin_report import read_pin_report, PinReportError
from permit_sheet import read_permit_sheet, PermitSheetError
from analytics_pdf import read_analytics_pdf, AnalyticsPdfError
from event_fixes import fix_events, add_mens_outerwear
import forms_api
from js_trim import trim_js
import pea_mine
from reports_parser import parse_report_file, ReportParseError
import levelset_sync
from state_patch import PatchError, _identity, apply_ops, canon, check_ops, inside_whole_key, keep_others_pea, union_merge
import setup_feed
import briefing_feed

app = Flask(__name__)
# The page is served from this same app, so it needs no cross-site access.
# Another site may call the API only if it's listed in ALLOWED_ORIGINS
# (comma-separated); by default none can read the replies.
_allowed_origins = [o.strip() for o in os.environ.get('ALLOWED_ORIGINS', '').split(',') if o.strip()]
if _allowed_origins:
    CORS(app, origins=_allowed_origins)

# ===== SESSION / AUTH CONFIG =====
app.secret_key = os.environ.get('FLASK_SECRET_KEY')
if not app.secret_key:
    print('[STARTUP WARNING] FLASK_SECRET_KEY is not set — set it in Render env vars. '
          'Falling back to a random key, which means every manager gets logged out on each restart/deploy.')
    app.secret_key = os.urandom(32)

app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE='Lax',
    SESSION_COOKIE_SECURE=True,          # Render serves HTTPS; set False only for local http testing
    # Signed in until signed out (Tim, Oct 25 2026); a removed PIN, a
    # changed PIN, a removed device or "sign out everywhere" ends a session
    # (_check_session), and a manager or director PIN still lasts 12 hours.
    PERMANENT_SESSION_LIFETIME=timedelta(days=400),
)

# Fields that require an authenticated manager session to change. A
# change-based save (/api/state/patch) drops changes to these without one;
# the whole-section saves from older pages compare old vs. new per key. The
# product bookkeeping keys travel with `products` so a non-manager save
# can't leave them out of step with the stored list.
MANAGER_ONLY_KEYS = {
    'wasteTarget', 'safeTarget', 'products',
    'deletedProductIds', 'productFixesVersion', 'productCategoryOrder',
    'lxPillars', 'lxMetrics', 'lxLastUpdated', 'lxQuarters',
    'gxData', 'txData', 'homeData', 'storeEvents', 'directors', 'leaderRoster', 'peaGoals',
    'kitchenPages',    # who sees the kitchen pages, past the rosters' side (Team and sign-in; Tim, Dec 17 2026)
    'positionLists',   # Set Ups' positions per daypart: directors and the Admin Team (Tim, Oct 30 2026)
    'peaRatings', 'peaNameAliases',
    'dataUploadLog', 'dataUploadSettings', 'productivityProfiles', 'reportData',
    'launchMode', 'safeOrderSettings', 'safeOrders',
    # People data (below): private, so only a manager session changes it.
    'eoiSubmissions', 'trainerTrainees', 'trainerProgress', 'teamLeadTrainees',
    'teamLeadProgress', 'scoreboardItems', 'leaderNotes', 'leaderFocus', 'teamNotes',
    # Sales and labor history (below): private, so only a manager session changes it.
    'salesHistory', 'forecastSettings', 'forecastLog', 'daypartWeeks', 'laborByDaypart',
    # Uniform orders (below): names and paycheck deductions, so only a manager session.
    'uniformOrders', 'uniformCatalog',
    # Accountability points (below): disciplinary records, so only a manager session.
    'pointsRecords', 'pointsUploads', 'pointsSettings', 'pointsTeam', 'pointsMemos',
}

# Sections sent only to a manager session: PEA ratings, people data
# (Expression of Interest submissions, trial progress), safe counts and the
# daily sales and labor history behind the Forecast page. Anyone else gets
# every other section. The keys in pea, people and forecast are manager-only
# above; safe counts are append-only below, since leaders log them from any
# device.
PRIVATE_SECTIONS = ('pea', 'people', 'safe', 'forecast', 'orders', 'points', 'safeOrders')

# Keys a device without a manager session may add to but never change or
# remove. It isn't sent these (they're private), so what it sends can only be
# new entries; anything else is dropped.
APPEND_ONLY_KEYS = {'safeCounts'}

# Keys that moved to another section: {key: (old section, new section)}.
# Stored data is moved on the first read, and a page still running the old
# code has its changes to them filed under the new section (as additions).
MOVED_KEYS = {'safeCounts': ('ops', 'safe')}

def _append_only_ops(ops):
    """Changes to append-only keys reduced to additions: a list's new items.
    A whole list sent as a value counts as adding each of its items."""
    out = []
    for op in ops:
        if op['p'][0] not in APPEND_ONLY_KEYS:
            out.append(op)
            continue
        if len(op['p']) != 1:
            continue
        if op['o'] == 'arr' and op.get('add'):
            # Additions only: never "replace the record with this id".
            out.append({'o': 'arr', 'p': op['p'], 'add': [{k: v for k, v in a.items() if k != 'rep'} for a in op['add']]})
        elif op['o'] == 'set' and isinstance(op.get('v'), list):
            counts = Counter(canon(v) for v in op['v'])
            items, seen = [], set()
            for v in op['v']:
                k = canon(v)
                if k not in seen:
                    seen.add(k)
                    items.append({'v': v, 'n': counts[k], 'i': 0, 'end': True})
            if items:
                out.append({'o': 'arr', 'p': op['p'], 'add': items})
    return out

def _changed_manager_fields(old_state, new_state):
    return sorted(
        key for key in MANAGER_ONLY_KEYS
        if json.dumps(old_state.get(key), sort_keys=True) != json.dumps(new_state.get(key), sort_keys=True)
    )

def _keep_stored_manager_fields(old_state, new_state):
    for key in MANAGER_ONLY_KEYS:
        if key in old_state:
            new_state[key] = old_state[key]
        else:
            new_state.pop(key, None)
    return new_state

# ===== SAVED STATE, IN SECTIONS =====
# The app's data is stored as one JSON string per section under state/<name>,
# so a save sends only the sections that changed (a Set Ups tap no longer
# re-sends PEA ratings, history, Sales Mix, ...). This map must match
# STATE_SECTIONS in static/js/storage.js (tests/test_state.py checks it).
# A key in no section goes to 'misc'.
STATE_ROOT = 'state'
STATE_SECTIONS = {
    'manager': ['wasteTarget', 'safeTarget', 'products', 'deletedProductIds', 'productFixesVersion',
                'productCategoryOrder', 'lxPillars', 'lxMetrics', 'lxLastUpdated', 'gxData', 'txData',
                'homeData', 'dataUploadLog', 'dataUploadSettings', 'productivityProfiles', 'reportData',
                'launchMode', 'storeEvents', 'directors', 'leaderRoster', 'peaGoals', 'safeOrderSettings',
                'positionLists', 'kitchenPages'],
    'pea': ['peaRatings', 'peaNameAliases'],
    'rosters': ['fohRoster', 'bohRoster', 'rosterPosted', 'truckShifts', 'adminShifts'],
    'setups': ['posAssignments', 'posVacancyFlags', 'setupDayTypes', 'lastUpdated',
               'breakCountdowns', 'completedBreaks', 'zoneOwners', 'posNotes', 'callIns', 'roleBoards', 'trainPairs'],
    'history': ['setupHistory', 'numbersHistory', 'wasteMonthlyHistory', 'zoneChecklistHistory', 'leaderTransitionHistory'],
    'waste': ['entries', 'wasteDays', 'formDone', 'formDoneDate', 'wasteLogLastClosedOut', 'wasteRemoved'],
    'ops': ['foodSafetyDays', 'foodSafetyWalkthroughs', 'fohOEDays', 'fohOEChecked', 'fohOECheckedDate',
            'fohLeaderTransitionChecked', 'fohLeaderTransitionDate', 'zoneChecklistState',
            'numbersData'],
    'safe': ['safeCounts'],
    'people': ['eoiSubmissions', 'trainerTrainees', 'trainerProgress', 'teamLeadTrainees',
               'teamLeadProgress', 'scoreboardItems', 'leaderNotes', 'leaderFocus', 'teamNotes'],
    'prep': ['prepBuffers', 'prepSoldEntries', 'prepWasteEntries', 'prepStockoutEvents', 'prepHistorySeeded'],
    'prepTimes': ['prepTimes', 'prepTimers'],
    # Counts made today on the Prep Board (Tim, Oct 20 2026): a section of its
    # own, so a page on older code never drops it when it saves the prep data.
    'prepLive': ['prepMade'],
    'cem': ['cemEntries'],
    'forecast': ['salesHistory', 'forecastSettings', 'forecastLog', 'daypartWeeks', 'laborByDaypart'],
    'orders': ['uniformOrders', 'uniformCatalog'],
    # The LX board by quarter (lx-quarters.js; Tim, Oct 23 2026).
    'lx': ['lxQuarters'],
    # Change orders placed, and when each arrives (safe-order.js; Tim, Oct 23 2026).
    'safeOrders': ['safeOrders'],
    'points': ['pointsRecords', 'pointsUploads', 'pointsSettings', 'pointsTeam', 'pointsMemos'],
    'misc': [],
}
SECTION_OF_KEY = {key: name for name, keys in STATE_SECTIONS.items() for key in keys}

def _split_state(state):
    sections = {name: {} for name in STATE_SECTIONS}
    for key, value in state.items():
        sections[SECTION_OF_KEY.get(key, 'misc')][key] = value
    return sections

# The latest saved data is kept in memory with a version tag per section, so
# a page asking "anything new?" costs Firebase nothing, and a save applies its
# changes to the latest data. This assumes one server process (Render runs
# `gunicorn app:app`: one worker); the lock covers threads within it.
#
# Page loads are answered from memory too (Oct 18 2026, after the data
# audit): each one used to re-read the whole state/ tree (~1.3 MB) while
# holding the lock, so phones opening at shift change queued behind each
# other and every save and sync waited. Only this server writes state/, so
# memory is current. Firebase is still read on a cold start, a few times in
# the first minutes after a start (the old server can take a save while a
# deploy overlaps), at most every CACHE_REFRESH_SECONDS in the background
# while pages are open, and fresh for the full backup. The read runs outside the
# lock, and a section saved during it keeps what was saved.
_state_lock = threading.RLock()
_cache = {}            # section name -> {'data': dict, 'ver': str, 'canon': str}
_cache_ready = False
_refresh_lock = threading.Lock()   # one Firebase read of state/ at a time
_refresh_running = False           # a background re-read is under way
_cache_read_at = 0.0               # time.monotonic() of the last full read
_write_gen = 0                     # counts section writes
_written_gen = {}                  # section name -> _write_gen of its last write
CACHE_REFRESH_SECONDS = 6 * 60 * 60   # was 30 min, then 2 h: each re-read is the whole of state/, ~1.2 MB, 27 MB a day with the starts (Dec 13 2026)
BOOT_REFRESH_SECONDS = (60, 180, 600)
_booted_at = time.monotonic()      # the first fill (a start); BOOT_REFRESH_SECONDS count from it
_boot_refreshes_done = 0
BUILD = (os.environ.get('RENDER_GIT_COMMIT') or '')[:12] or format(int(time.time()), 'x')

def _new_version():
    return format(int(time.time() * 1000), 'x') + secrets.token_hex(3)

def _parse_section(value):
    if not isinstance(value, str):
        return None
    try:
        parsed = json.loads(value)
    except (TypeError, ValueError):
        return None
    return parsed if isinstance(parsed, dict) else None

def _refresh_cache(only_if_cold=False):
    """Re-read every section from Firebase. False when nothing is stored yet
    (before the split). The download and parsing happen outside _state_lock,
    so syncs and saves carry on meanwhile; a section saved during the read
    keeps what was saved (the read may predate it). With only_if_cold, a
    request that waited while another filled the cache doesn't read again."""
    global _cache_ready, _cache_read_at, _booted_at, _boot_refreshes_done
    with _refresh_lock:
        if only_if_cold and not _cache_cold():
            return True
        with _state_lock:
            gen = _write_gen
        raw = db.reference(STATE_ROOT).get()
        if not isinstance(raw, dict):
            return False
        if any(isinstance(_parse_section(raw.get(old)), dict) and key in _parse_section(raw.get(old)) for key, (old, _) in MOVED_KEYS.items()):
            # A key still in its old section: move it with saves held, from
            # a read no save can have overtaken (rare: once per moved key).
            with _state_lock:
                raw = db.reference(STATE_ROOT).get()
                if not isinstance(raw, dict):
                    return False
                _move_stored_keys(raw)
                gen = _write_gen
        fresh = {}
        for name in STATE_SECTIONS:
            data = _parse_section(raw.get(name)) or {}
            fresh[name] = (data, canon(data))
        with _state_lock:
            if _cache_cold():
                _booted_at, _boot_refreshes_done = time.monotonic(), 0
            for name, (data, data_canon) in fresh.items():
                if _written_gen.get(name, 0) > gen:
                    continue
                old = _cache.get(name)
                if old is None or old['canon'] != data_canon:
                    _cache[name] = {'data': data, 'ver': _new_version(), 'canon': data_canon}
            _cache_ready = True
            _cache_read_at = time.monotonic()
        _apply_event_fixes()
        _apply_once('uniformMensOuterwear', 'uniformCatalog', add_mens_outerwear)
        return True

def _apply_event_fixes():
    """One-time corrections to the saved Events (event_fixes.py), applied
    while an event still holds the misread text: a deploy that overlapped an
    old server's save gets them again on the next read. Never fails a load."""
    try:
        name = next((n for n, keys in STATE_SECTIONS.items() if 'storeEvents' in keys), None)
        with _state_lock:
            entry = _cache.get(name)
            data = entry['data'] if entry else None
            if not isinstance(data, dict) or not isinstance(data.get('storeEvents'), list):
                return
            fixed, changed = fix_events(data['storeEvents'])
            if not changed:
                return
            _write_section(name, dict(data, storeEvents=fixed))
        print(f"[EVENTS] corrected {len(changed)}: {'; '.join(changed)}")
    except Exception as e:
        print(f"[EVENTS] corrections not applied: {type(e).__name__}")

ONCE_PATH = 'secure/appliedOnce'   # {name: time}: one-time changes already made


def _apply_once(mark, key, change):
    """A one-time change to a saved key, marked done in Firebase so it never
    runs again (and an item deleted afterwards stays deleted). A key never
    saved yet (the page's built-in list in use) needs nothing; the mark is
    still set. Never fails a load."""
    try:
        if db.reference(f'{ONCE_PATH}/{mark}').get():
            return
        name = next((n for n, keys in STATE_SECTIONS.items() if key in keys), None)
        with _state_lock:
            entry = _cache.get(name)
            data = entry['data'] if entry else None
            if not isinstance(data, dict):
                return
            value = data.get(key)
            if isinstance(value, list):
                changed, n = change(value)
                if n:
                    _write_section(name, dict(data, **{key: changed}))
                    print(f"[ONCE] {mark}: {n} added")
        db.reference(f'{ONCE_PATH}/{mark}').set(int(time.time()))
    except Exception as e:
        print(f"[ONCE] {mark} not applied: {type(e).__name__}")

def _cache_cold():
    return not _cache_ready or not _cache

def _cache_due():
    """Time for a background re-read: the follow-ups after a start (a save
    the old server took while a deploy overlapped), then every
    CACHE_REFRESH_SECONDS."""
    now = time.monotonic()
    if _boot_refreshes_done < len(BOOT_REFRESH_SECONDS) and now - _booted_at >= BOOT_REFRESH_SECONDS[_boot_refreshes_done]:
        return True
    return now - _cache_read_at >= CACHE_REFRESH_SECONDS

def _refresh_if_due():
    """Start a background re-read when one is due and none is running; the
    reply in hand doesn't wait for it."""
    global _boot_refreshes_done, _refresh_running
    with _state_lock:
        if _refresh_running or _cache_cold() or not _cache_due():
            return
        _refresh_running = True
        now = time.monotonic()
        while _boot_refreshes_done < len(BOOT_REFRESH_SECONDS) and now - _booted_at >= BOOT_REFRESH_SECONDS[_boot_refreshes_done]:
            _boot_refreshes_done += 1
    def run():
        global _refresh_running
        try:
            _refresh_cache()
        except Exception as e:
            print(f"[STATE REFRESH ERROR] {e}")
        finally:
            with _state_lock:
                _refresh_running = False
    threading.Thread(target=run, daemon=True).start()

def _move_stored_keys(raw):
    """Move any key still stored in its old section (MOVED_KEYS) to its new
    one, in Firebase and in `raw`. A list already in the new section keeps
    its items and gains the old section's."""
    for key, (old_name, new_name) in MOVED_KEYS.items():
        old = _parse_section(raw.get(old_name))
        if not old or key not in old:
            continue
        new = _parse_section(raw.get(new_name)) or {}
        moving = old.pop(key)
        if key in new and isinstance(new[key], list) and isinstance(moving, list):
            have = {canon(v) for v in new[key]}
            new[key] = new[key] + [v for v in moving if canon(v) not in have]
        elif key not in new:
            new[key] = moving
        for name, section in ((new_name, new), (old_name, old)):
            raw[name] = _dumps(section)
            db.reference(f'{STATE_ROOT}/{name}').set(raw[name])
        print(f"[STATE] Moved {key} from {old_name} to {new_name}")

def _ensure_cache(migrate=False):
    """Fill a cold cache from Firebase (with migrate, from the old appState
    blob on the very first run). True once there's data. Never call it, or
    anything that may refresh, while holding _state_lock: _refresh_cache
    takes _refresh_lock first, and the background read holds that while it
    waits for _state_lock."""
    if not _cache_cold() or _refresh_cache(only_if_cold=True):
        return True
    if not migrate:
        return False
    with _state_lock:
        _migrate_legacy_state()
    return _refresh_cache()

def _read_sections():
    """{name: dict} for every section, or None before the split."""
    if not _ensure_cache():
        return None
    with _state_lock:
        return {name: entry['data'] for name, entry in _cache.items()}

def _dumps(value):
    return json.dumps(value, separators=(',', ':'), ensure_ascii=False)

# Firebase's tag for each section as this server last wrote it. A save
# writes only if the stored section still carries that tag: during a deploy
# the old and the new server both run for a moment, and the new one, having
# read the data as it started, used to write its older copy over saves the
# old one took meanwhile, losing Set Ups changes (shift simulator, Oct 25
# 2026). Now the losing write applies its changes to the stored copy instead.
_etags = {}

_quiet_said = set()

# Firebase's tag is a hash of the stored value. When a quiet write sends no
# tag back, the next save used to read the whole section again just to get
# one: Set Ups and the lists, both ways on every save, about two thirds of the
# database downloads (Health, Dec 13 2026: the "Saved data, read" rows matched
# the "written" ones to the decimal). The server learns which way of working
# the tag out matches the one Firebase sent with a section it read, and from
# then on works out the tag of what it wrote. A wrong tag only costs a refused
# write, which carries the stored copy (the condition still holds); no rule
# that matches leaves saves as they were, through the library's own write.
_tag_rule = {'rule': None, 'tried': False}

def _tag_candidates(value):
    if not isinstance(value, str):
        return {}
    out = {}
    for name, text in (('utf8', json.dumps(value, ensure_ascii=False)), ('ascii', json.dumps(value))):
        out[name] = base64.b64encode(hashlib.sha1(text.encode('utf-8')).digest()).decode()
    return out

def _learn_tag_rule(stored, tag):
    """Note which way of working out a tag gives the one Firebase sent with stored."""
    if _tag_rule['rule'] or not tag or not isinstance(stored, str):
        return
    theirs = str(tag).strip('"')
    for name, mine in _tag_candidates(stored).items():
        if mine == theirs:
            _tag_rule['rule'] = name
            print(f'[STATE PATCH] tags worked out here ({name}): a save no longer reads its section back')
            return
    if not _tag_rule['tried']:
        _tag_rule['tried'] = True
        print('[STATE PATCH] Firebase tags could not be worked out here; saves use the plain conditional write')

def _tag_of(value):
    rule = _tag_rule['rule']
    return _tag_candidates(value).get(rule) if rule else None

def _set_if_unchanged_quiet(ref, etag, value):
    """ref.set_if_unchanged without the copy of the section Firebase sends
    back. The library's conditional write leaves out print=silent, so every
    save downloaded the whole section it had just sent (Set Ups is ~130 KB,
    saved hundreds of times a day): most of the hub's downloads (Dec 3 2026).
    Same answer as set_if_unchanged: (written, stored value, new tag). A new
    tag of None means Firebase sent none back; a refused write whose reply
    carries no stored copy reads it. Fakes (tests, the shift simulator)
    use their own set_if_unchanged."""
    client = getattr(ref, '_client', None)
    if not isinstance(ref, db.Reference) or client is None or 'refused' in _quiet_said:
        return ref.set_if_unchanged(etag, value)
    if 'without' in _quiet_said and _tag_rule['tried'] and not _tag_rule['rule']:
        # No tag comes back and none can be worked out: the library's write
        # sends the section back with its tag, which beats reading it again.
        return ref.set_if_unchanged(etag, value)
    try:
        resp = client.request('put', ref._add_suffix(), json=value, params='print=silent',
                              headers={'if-match': etag, 'X-Firebase-ETag': 'true'})
        new_etag = resp.headers.get('ETag')
        said = 'with' if new_etag else 'without'
        if said not in _quiet_said:
            _quiet_said.add(said)
            print(f'[STATE PATCH] quiet conditional write answered {said} a new tag')
        return True, value, new_etag
    except firebase_admin.exceptions.FailedPreconditionError as error:
        resp = error.http_response
        stored, tag = None, None
        if resp is not None and resp.content and resp.headers.get('ETag'):
            try:
                stored, tag = resp.json(), resp.headers['ETag']
            except ValueError:
                stored, tag = None, None
        if tag is None:
            stored, tag = ref.get(etag=True)
        _learn_tag_rule(stored, tag)
        return False, stored, tag
    except firebase_admin.exceptions.InvalidArgumentError as error:
        # Firebase won't take the two together: save as before, from now on.
        _quiet_said.add('refused')
        print(f'[STATE PATCH] quiet conditional write refused ({error}); using the plain one')
        return ref.set_if_unchanged(etag, value)

def _write_if_unchanged(ref, name, section_dict, ops):
    """Write section_dict unless another server changed the section since
    this one last wrote it; then apply ops to the stored copy and try again.
    Returns (what was written, whether it was rebuilt from the stored copy)."""
    etag = _etags.get(name)
    rebuilt = False
    if etag is None:
        # No tag yet (first save since a start): the stored copy is the base,
        # since this server's may be older than it.
        stored, etag = ref.get(etag=True)
        _learn_tag_rule(stored, etag)
        fresh = apply_ops(_parse_section(stored) or {}, ops)
        rebuilt = canon(fresh) != canon(section_dict)
        section_dict = fresh
    for _ in range(4):
        written = _dumps(section_dict)
        ok, stored, new_etag = _set_if_unchanged_quiet(ref, etag, written)
        if new_etag is None and ok:
            new_etag = _tag_of(written)
        if new_etag is None and ok:
            # No tag came back: the next save reads one (as after a start).
            _etags.pop(name, None)
            return section_dict, rebuilt
        _etags[name] = new_etag
        if ok:
            return section_dict, rebuilt
        print(f'[STATE PATCH] {name} was changed by another server; applying this save to its copy')
        section_dict, etag, rebuilt = apply_ops(_parse_section(stored) or {}, ops), new_etag, True
    raise RuntimeError(f'Section {name} kept changing under this save')

def _write_section(name, section_dict, ops=None):
    """Save one section and keep it in memory. With ops (a page's changes),
    the write is conditional (_write_if_unchanged). Returns True when the
    section was rebuilt from a stored copy another server wrote."""
    global _write_gen
    with _state_lock:
        ref = db.reference(f'{STATE_ROOT}/{name}')
        rebuilt = False
        if ops is not None and hasattr(ref, 'set_if_unchanged'):
            section_dict, rebuilt = _write_if_unchanged(ref, name, section_dict, ops)
        else:
            ref.set(_dumps(section_dict))
            _etags.pop(name, None)
        _write_gen += 1
        _written_gen[name] = _write_gen
        old = _cache.get(name)
        new_canon = canon(section_dict)
        if old is None or old['canon'] != new_canon:
            _cache[name] = {'data': section_dict, 'ver': _new_version(), 'canon': new_canon}
            if old is not None and ops is not None and not rebuilt:
                _delta_note(name, old['ver'], _cache[name]['ver'], ops)
        return rebuilt

# ===== SYNC BY CHANGES (Dec 17 2026) =====
# Render's bandwidth (Tim, Dec 17 2026: the Hobby plan's 5 GB a month ran
# out on the 17th). Every phone and store iPad asks /api/state/sync every 30
# seconds, and a zone tick or a Set Ups spot on any one of them sent every
# other one the whole section again (Set Ups ~14 KB zipped, zone ticks ~9 KB),
# hundreds of times a day each. Now the server keeps the last changes saved
# to each section (the very changes /api/state/patch applied), and a page that
# asks for them (`deltas`) gets those in place of the section when it holds a
# version they start from. A checksum of the section as it now stands rides
# along (`sum`); a page that doesn't arrive at it asks for the whole section
# again, so the worst case is what was sent before. Anything that changes a
# section another way (a whole save, a re-read, the 14-day trim) leaves no
# changes to follow, and the section goes whole as before.
STATE_DELTAS_KEPT = 120              # changes kept a section
STATE_DELTA_BYTES = 400 * 1024       # and at most this much of them
_deltas = {}                         # section -> [(from ver, to ver, ops, bytes)], oldest first
_delta_sums = {}                     # section -> (ver, sum) of the latest

def _delta_note(name, from_ver, to_ver, ops):
    # Under _state_lock (from _write_section).
    size = len(_dumps(ops))
    log = _deltas.setdefault(name, [])
    log.append((from_ver, to_ver, ops, size))
    total = sum(e[3] for e in log)
    while log and (len(log) > STATE_DELTAS_KEPT or total > STATE_DELTA_BYTES):
        total -= log.pop(0)[3]

def state_sum(text):
    """FNV-1a (32 bit) of a section's canon, as UTF-8: the page works out
    the same (stateSum in state-patch.js)."""
    h = 0x811c9dc5
    for b in text.encode('utf-8'):
        h = ((h ^ b) * 0x01000193) & 0xffffffff
    return format(h, '08x')

def _section_sum(name):
    entry = _cache[name]
    hit = _delta_sums.get(name)
    if not hit or hit[0] != entry['ver']:
        hit = (entry['ver'], state_sum(entry['canon']))
        _delta_sums[name] = hit
    return hit[1]

def _state_deltas(have, names):
    """{section: {'ops', 'sum'}} for each of names this session may have
    changes for (under _state_lock): the page holds a version the kept
    changes lead on from, and they are smaller than the section."""
    out = {}
    for name in names:
        entry = _cache.get(name)
        if not entry or name not in _deltas:
            continue
        if name == 'waste' and not session.get('manager'):
            continue                 # a team device holds a trimmed copy (_section_for_session)
        if name in PRIVATE_SECTIONS and not session.get('manager'):
            continue
        after = {e[0]: e for e in _deltas[name]}
        ver, ops, size = have.get(name), [], 0
        while ver in after and ver != entry['ver'] and len(ops) <= STATE_DELTAS_KEPT * 8:
            _, ver, step, n = after[ver]
            ops.extend(step)
            size += n
        if ver != entry['ver'] or not ops or size * 2 > len(entry['canon']):
            continue
        out[name] = {'ops': ops, 'sum': _section_sum(name)}
    return out

def _gate_section(name, new_section, old_section):
    """A save without a manager session keeps the stored manager-only
    fields. Returns (section to store, [ignored field names])."""
    if session.get('manager') or old_section is None:
        return new_section, []
    if not any(key in MANAGER_ONLY_KEYS for key in STATE_SECTIONS.get(name, [])) and not any(key in MANAGER_ONLY_KEYS for key in new_section):
        return new_section, []
    ignored = _changed_manager_fields(old_section, new_section)
    if ignored:
        new_section = _keep_stored_manager_fields(old_section, dict(new_section))
    return new_section, ignored

def _migrate_legacy_state():
    """First load after the split: copy the single appState blob into
    sections. The old blob is left in place as a backup."""
    raw = db.reference(APP_STATE_PATH).get()
    legacy = None
    if isinstance(raw, str):
        try:
            legacy = json.loads(raw)
        except (TypeError, ValueError):
            legacy = None
    if not isinstance(legacy, dict):
        return {}
    sections = _split_state(legacy)
    for name, section in sections.items():
        _write_section(name, section)
    print(f"[STATE] Migrated appState into {len(sections)} sections")
    return sections

# ===== FIREBASE PROXY LIMITS =====
# The page only ever reads and writes one path: the app-state blob. The proxy
# refuses everything else. In particular secure/managerPinHash must never be
# reachable: reading it would let anyone brute-force a short PIN offline, and
# writing it would let anyone set their own PIN and unlock Manage.
APP_STATE_PATH = 'appState'
MAX_STATE_BYTES = 8 * 1024 * 1024   # far above today's state; stops junk floods

def _state_path_or_error(data):
    path = (data or {}).get('path', '')
    if path != APP_STATE_PATH:
        return None, (jsonify({'error': 'Path not allowed'}), 403)
    return path, None

# ===== WHO MAY STILL TRY A PIN =====
# The rules are sign_in_guard.py (Tim, Dec 24 2026). Here: who is asking, the
# cookie that says a phone was signed in on before, and the copy kept across
# a restart, one small record written only when something locks or is let go.
import sign_in_guard
from itsdangerous import BadSignature, URLSafeSerializer

GUARD_PATH = 'secure/signInGuard'
PHONE_COOKIE = 'hub_phone'
PHONE_COOKIE_PATH = '/api/manager'       # the sign-in and status calls only, never on every sync

def _guard_load():
    raw = db.reference(GUARD_PATH).get()
    return json.loads(raw) if isinstance(raw, str) else None

def _guard_save(kept):
    db.reference(GUARD_PATH).set(json.dumps(kept, separators=(',', ':')))

_guard = sign_in_guard.Guard(load=_guard_load, save=_guard_save)

def _client_ip():
    # Render appends the connecting address to X-Forwarded-For; anything
    # before it came from the client and can be forged to dodge the throttle.
    forwarded = request.headers.get('X-Forwarded-For', '')
    return forwarded.split(',')[-1].strip() if forwarded else request.remote_addr

def _connection_key():
    """The connection asking, hashed. An IPv6 address counts as its /64: one
    home or phone line holds that many addresses."""
    ip = str(_client_ip() or '')
    try:
        addr = ipaddress.ip_address(ip)
        if addr.version == 6 and not addr.ipv4_mapped:
            ip = str(ipaddress.ip_network(f'{ip}/64', strict=False))
    except ValueError:
        pass
    key = app.secret_key if isinstance(app.secret_key, bytes) else str(app.secret_key).encode()
    return hmac.new(key, ip.encode(), 'sha256').hexdigest()[:20]

def _phone_signer():
    return URLSafeSerializer(app.secret_key, salt='hub-phone')

def _phone_cookie():
    """{i: this phone's id, w: who last signed in on it, n: their name}, only
    as this server signed it; {} for none."""
    try:
        got = _phone_signer().loads(request.cookies.get(PHONE_COOKIE) or '')
    except BadSignature:
        return {}
    return got if isinstance(got, dict) and re.fullmatch(r'[0-9a-f]{16}', str(got.get('i') or '')) else {}

def _phone_kind():
    ua = request.headers.get('User-Agent', '')
    for word, kind in (('iPhone', 'iPhone'), ('iPad', 'iPad'), ('Android', 'Android phone'), ('Macintosh', 'Mac or iPad'), ('Windows', 'Windows computer')):
        if word in ua:
            return kind
    return 'phone or computer'

def _phone_user():
    """(key, name) of whoever is signed in here, as the cookie remembers them."""
    user = session.get('user')
    if not isinstance(user, dict):
        return '', ''
    name = str(user.get('name') or '').strip()
    if name:
        return _person_key(name), name
    return ('pin-director', 'the director PIN') if session.get('director') else ('pin-manager', 'the manager PIN')

def _guard_who():
    dev = session.get('device')
    base = {'conn': _connection_key(), 'kind': _phone_kind(), 'back': bool(_phone_cookie())}
    if isinstance(dev, dict) and dev.get('id'):
        return dict(base, phone=str(dev['id']), known='d-' + str(dev['id']), device=True, name=str(dev.get('name') or ''))
    c = _phone_cookie()
    known, name = _phone_user()
    return dict(base, phone=c.get('i') or getattr(_this_call, 'phone_id', ''), known=known or c.get('w') or '', device=False, name=name or c.get('n') or '')

@app.after_request
def _keep_phone_cookie(resp):
    """A phone gets its id at its first try, and who signed in on it once
    someone has. A store device is told by its own sign-in instead."""
    if request.path not in ('/api/manager/login', '/api/manager/status') or session.get('device'):
        return resp
    try:
        c = _phone_cookie()
        known, name = _phone_user()
        if not c and not known and not getattr(_this_call, 'phone_id', ''):
            return resp
        want = {'i': c.get('i') or getattr(_this_call, 'phone_id', '') or secrets.token_hex(8), 'w': known or c.get('w') or '', 'n': name or c.get('n') or ''}
        if want != c:
            resp.set_cookie(PHONE_COOKIE, _phone_signer().dumps(want), max_age=400 * 86400, path=PHONE_COOKIE_PATH, httponly=True,
                            secure=app.config['SESSION_COOKIE_SECURE'], samesite='Lax')
    except Exception as e:
        print(f'[SIGN-IN GUARD] phone cookie: {type(e).__name__}')
    return resp

def _clock_words(until):
    """'at 10:45 PM', or 'tomorrow at 9:12 PM', in the store's time."""
    t, now = (datetime.fromtimestamp(x, setup_feed.STORE_TZ) for x in (until, time.time()))
    words = t.strftime('%I:%M %p').lstrip('0')
    return ('at ' if t.date() == now.date() else 'tomorrow at ') + words

def _wait_reply(who, until):
    """The 429 for a phone that has to wait: until when, and past the first
    minute the code a director or the Admin Team finds it by."""
    if until - time.time() <= sign_in_guard.WAITS[0]:
        return jsonify({'error': 'Too many tries. Wait a minute, then try again.'}), 429
    at = _clock_words(until)
    code = sign_in_guard.code_of(who['phone'])
    return jsonify({'error': f'Too many wrong PINs. Try again {at}. To get in sooner, give a director or the Admin Team this code: {code}', 'at': at, 'until': int(until), 'code': code}), 429

# Google sign-ins can't be guessed, so a phone's PIN lockout never stops one
# (it is also a director's way in to excuse their own phone). Only junk sent
# to Google's check is slowed, by connection; so is trying one manager PIN
# after another on the page that sets the other (_pin_taken).
TRIES = {'google': (10, 60), 'set-pin': (10, 3600)}
_tries = defaultdict(list)

def _tries_spent(kind):
    now, key, (most, seconds) = time.time(), (kind, _connection_key()), TRIES[kind]
    kept = [t for t in _tries.pop(key, []) if now - t < seconds]
    if kept:
        _tries[key] = kept
    return len(kept) >= most

def _tried(kind):
    _tries[(kind, _connection_key())].append(time.time())

# Firebase config
FIREBASE_DB_URL = 'https://cfa-buda-ops-hub-default-rtdb.firebaseio.com'

_cred_json = os.environ.get('FIREBASE_SERVICE_ACCOUNT_KEY')
if _cred_json:
    _cred = credentials.Certificate(json.loads(_cred_json))
    # A database call gives up after 15 s (the default is 120 s, retried
    # once): saves wait in line, so one stuck call held every phone (TIM-94).
    firebase_admin.initialize_app(_cred, {'databaseURL': FIREBASE_DB_URL, 'httpTimeout': 15})
else:
    print('[STARTUP WARNING] FIREBASE_SERVICE_ACCOUNT_KEY is not set — Firebase reads/writes will fail.')

# ===== DATABASE DOWNLOADS (Tim, Dec 3 2026) =====
# Firebase bills what the database sends back: every read, and the copy of
# the data a write gets back unless it asks for none. 658 MB in December's
# first three days for a 3.75 MB database. Each reply's size is counted by
# where it came from (the first two parts of the path; a write's reply is
# "w:"), added to Hub Health's day record (fbDown, bytes; fbCalls) and
# logged each hour, so the next question is answered by numbers. The size
# is the reply's body as read, before Firebase's own overhead.
_fb_meter = {'lock': threading.Lock(), 'down': {}, 'calls': {}, 'out': {}, 'outCalls': {}, 'logged': time.time()}
FB_METER_LOG_SECONDS = 3600


def _fb_meter_key(method, url):
    path = str(url or '').split('?', 1)[0]
    path = path.split('firebaseio.com', 1)[-1].strip('/')
    if path.endswith('.json'):
        path = path[:-5]
    parts = [p for p in path.split('/') if p][:2]
    key = '~'.join(re.sub(r'[.#$\[\]]', '_', p)[:40] for p in parts) or 'root'
    return key if str(method).lower() == 'get' else 'w:' + key


def _fb_meter_note(method, url, resp):
    try:
        n = len(resp.content or b'') if resp is not None else 0
    except Exception:
        n = 0
    key = _fb_meter_key(method, url)
    with _fb_meter['lock']:
        _fb_meter['down'][key] = _fb_meter['down'].get(key, 0) + n
        _fb_meter['calls'][key] = _fb_meter['calls'].get(key, 0) + 1
        due = time.time() - _fb_meter['logged'] >= FB_METER_LOG_SECONDS
    if due:
        _fb_meter_flush()


def _fb_meter_flush():
    """Log the counts since the last time and add them to Hub Health's day."""
    with _fb_meter['lock']:
        down, calls, out, out_calls = _fb_meter['down'], _fb_meter['calls'], _fb_meter['out'], _fb_meter['outCalls']
        _fb_meter.update(down={}, calls={}, out={}, outCalls={}, logged=time.time())
    if not down and not out:
        return
    if down:
        top = sorted(down.items(), key=lambda kv: -kv[1])[:8]
        print(f"[DOWNLOADS] {sum(down.values()) / 1e6:.1f} MB since the last note: "
              + ', '.join(f'{k} {v / 1e6:.2f} MB/{calls.get(k, 0)}' for k, v in top))
    if out:
        top = sorted(out.items(), key=lambda kv: -kv[1])[:8]
        print(f"[SENT] {sum(out.values()) / 1e6:.1f} MB to the phones since the last note: "
              + ', '.join(f'{k} {v / 1e6:.2f} MB/{out_calls.get(k, 0)}' for k, v in top))
    try:
        _health_note({'fbDown': down, 'fbCalls': calls, 'webOut': out, 'webCalls': out_calls})
    except Exception as e:
        print(f'[DOWNLOADS] not noted: {type(e).__name__}')


def _fb_meter_install():
    client = getattr(db, '_Client', None)
    if client is None or getattr(client.request, '_metered', False):
        return
    plain = client.request

    def request(self, method, url, **kwargs):
        try:
            resp = plain(self, method, url, **kwargs)
        except Exception as e:
            _fb_meter_note(method, url, getattr(e, 'http_response', None))
            raise
        _fb_meter_note(method, url, resp)
        return resp
    request._metered = True
    client.request = request


_fb_meter_install()

# What the server sends the phones (Dec 17 2026: Render's Hobby plan allows
# 5 GB a month and charges past it; it ran out on the 17th). Counted by kind
# of reply as the bytes on the wire, about: a zipped reply as sent, a text
# reply Render zips on its way out at what zipping makes of it, plus a few
# hundred bytes of headers. Logged with [DOWNLOADS] and added to Hub
# Health's day (webOut, bytes; webCalls), Manage → Health "Data sent".
OUT_HEADER_BYTES = 300
_out_zipped = {}                     # static file path -> (mtime, bytes zipped)
_TEXT_TYPES = ('text/', 'application/json', 'application/javascript', 'image/svg')

def _out_key():
    if request.path.startswith('/static/'):
        return 'static'
    rule = request.url_rule.rule if request.url_rule is not None else None
    if rule is None:
        return 'other'
    if not rule.startswith('/api/'):
        return 'page'
    return re.sub(r'[.#$\[\]]', '_', rule[len('/api/'):].replace('/', '~'))[:60]

def _out_size(response):
    if response.status_code == 304 or request.method == 'HEAD':
        return OUT_HEADER_BYTES
    textual = (response.mimetype or '').startswith(_TEXT_TYPES)
    if response.direct_passthrough:
        n = response.content_length or 0
        if textual and request.path.startswith('/static/'):
            full = os.path.join(app.static_folder, request.path[len('/static/'):])
            try:
                mtime = os.path.getmtime(full)
                hit = _out_zipped.get(full)
                if not hit or hit[0] != mtime:
                    with open(full, 'rb') as f:
                        hit = (mtime, len(gzip.compress(f.read(), compresslevel=6)))
                    _out_zipped[full] = hit
                n = hit[1]
            except OSError:
                pass
        return n + OUT_HEADER_BYTES
    body = response.get_data()
    if textual and len(body) > 1400 and 'Content-Encoding' not in response.headers:
        return len(gzip.compress(body, compresslevel=1)) + OUT_HEADER_BYTES
    return len(body) + OUT_HEADER_BYTES

@app.after_request
def _out_meter(response):
    # Registered before every other after_request, so it runs last and sees
    # the reply as it goes out (zipped, cached or not).
    try:
        key, n = _out_key(), _out_size(response)
    except Exception:
        return response
    with _fb_meter['lock']:
        _fb_meter['out'][key] = _fb_meter['out'].get(key, 0) + n
        _fb_meter['outCalls'][key] = _fb_meter['outCalls'].get(key, 0) + 1
        due = time.time() - _fb_meter['logged'] >= FB_METER_LOG_SECONDS
    if due:
        _fb_meter_flush()
    return response

# ===== SERVE ROUTES =====

# The page's scripts and stylesheets are stamped (Tim, Oct 23 2026: Home took
# ten seconds on a phone). Unstamped, each of the 70-odd files was asked about
# again on every load; stamped, the browser keeps them, so a reload fetches
# only the page and its data. The page itself is always asked for fresh.
# Each file carries a fingerprint of its own contents, not the build (Oct 25
# 2026): with the build, every deploy sent every phone all 85 files again
# (9 s on a slow connection) though only a few had changed; now a phone
# fetches just the ones that did.
_PAGE_HTML = {}
_STAMP_RE = re.compile(r'((?:src|href)="(/static/[^"?#]+\.(?:js|css)))"')
_STAMPS = {}

def _file_stamp(path):
    """A short fingerprint of a /static/... file's contents (and, for a
    script, of the trimming it's sent with: _TRIM_VERSION)."""
    if path not in _STAMPS:
        try:
            with open(path.lstrip('/'), 'rb') as f:
                data = f.read()
            if path.endswith('.js'):
                data += _TRIM_VERSION
            _STAMPS[path] = hashlib.sha256(data).hexdigest()[:12]
        except OSError:
            _STAMPS[path] = None
    return _STAMPS[path]

# Scripts go out trimmed (js_trim.py; Tim, Nov 13 2026): comments,
# indentation and blank lines removed, about a sixth less to download on a
# first load, the program unchanged (tests/test_js_trim.py parses every
# script both ways). The files on disk keep every note. If trimming ever
# raises, the file is sent as written. Bump _TRIM_VERSION when js_trim.py
# changes what it produces, so browsers fetch the new copies.
_TRIM_VERSION = b'trim1'
_TRIMMED = {}

def _trimmed_script(path):
    """The bytes to send for static/<path> (a .js file), or None if it
    isn't there."""
    full = os.path.join(app.static_folder, path)
    try:
        mtime = os.path.getmtime(full)
    except OSError:
        return None
    hit = _TRIMMED.get(path)
    if hit and hit[0] == mtime:
        return hit[1]
    with open(full, encoding='utf-8') as f:
        src = f.read()
    try:
        out = trim_js(src)
    except Exception as e:
        print(f'[TRIM] {path} sent as written: {type(e).__name__}: {e}')
        out = src
    data = out.encode('utf-8')
    _TRIMMED[path] = (mtime, data)
    return data

def static_trimmed(filename):
    """Static files; a script is sent trimmed. Takes the place of Flask's
    own static view (below), which is still what sends everything else."""
    if filename.endswith('.js'):
        full = os.path.realpath(os.path.join(app.static_folder, filename))
        if full.startswith(os.path.realpath(app.static_folder) + os.sep):
            data = _trimmed_script(filename)
            if data is not None:
                return Response(data, mimetype='text/javascript')
    return app.send_static_file(filename)

app.view_functions['static'] = static_trimmed

def _page_html():
    if BUILD not in _PAGE_HTML:
        with open('cfa-buda-ops-hub-complete.html', encoding='utf-8') as f:
            html = f.read()
        html = _STAMP_RE.sub(lambda m: f'{m.group(1)}?v={_file_stamp(m.group(2)) or BUILD}"', html)
        # The Google button's client ID rides in the page, so the button
        # never waits on (or goes missing with) the status check (Tim, Oct 25
        # 2026: "sometimes it's not showing up"). Public by design.
        if GOOGLE_CLIENT_ID:
            meta = f'<meta name="google-client-id" content="{_html_escape(GOOGLE_CLIENT_ID)}">'
            html = html.replace('<meta charset="UTF-8">', '<meta charset="UTF-8">\n' + meta, 1)
        # The page says which page it is, so one that a phone kept can tell it
        # is old (storage.js hubOldCopy; see serve_html).
        html = html.replace('<title>', f'<meta name="hub-page" content="{_page_tag(html)}">\n<title>', 1)
        _PAGE_HTML.clear()
        _PAGE_HTML[BUILD] = html
    return _PAGE_HTML[BUILD]

def _page_tag(html):
    return hashlib.sha256(html.encode('utf-8')).hexdigest()[:16]

_PAGE_TAG_RE = re.compile(r'<meta name="hub-page" content="([0-9a-f]+)">')

def _page_now():
    """The tag of the page as it is served now."""
    return _PAGE_TAG_RE.search(_page_html()).group(1)

# Each page's own address (static/js/page-links.js PL_PATHS; Tim, Nov 23
# 2026): the same page answers every one, and the page opens the view the
# address names. tests/test_page_links.py keeps the two lists the same.
PAGE_PATHS = (
    '/setups', '/lists/zones', '/lists/huddle', '/lists/timers', '/lists/food-safety',
    '/lists/safe-count', '/prep', '/waste', '/scoreboards', '/schedule', '/tasks',
    '/calendar', '/forms', '/talent/profiles', '/roles', '/directors', '/numbers',
    '/numbers/forecast', '/numbers/cem', '/experience/gx', '/experience/tx',
    '/experience/lx', '/celebrate', '/our-why', '/manage', '/hub', '/pea', '/talent', '/talent/newhires', '/talent/trials',
    '/talent/guides',
    '/schedule/build', '/lists/hospitality', '/leaderboards', '/vendors', '/admin', '/admin/points', '/admin/change-fund', '/admin/onboarding', '/admin/pay-scale',
    '/needs-you',
)

# Our Team became Profiles (Dec 3 2026): an old link to /team lands there.
@app.route('/team', strict_slashes=False)
def old_team_page():
    return redirect('/talent/profiles', 302)

@app.route('/')
def serve_html():
    # Never kept on the device (Dec 24 2026): an iPhone's Safari, bringing a
    # tab back, opened a copy of the page from days before without asking
    # (`no-cache` only makes a normal load ask), and that old page then ran
    # the day's scripts and broke. `no-store` leaves no copy to reopen. It
    # gives up the 304 a phone got for the same page (~25 KB a load); a 304
    # would also keep an old copy alive, so none is ever sent.
    resp = Response(_page_html(), mimetype='text/html')
    resp.headers['Cache-Control'] = 'no-store'
    return resp

# The page's own files kept on the device (static/sw.js; Render bandwidth,
# Dec 18 2026: 165 MB of scripts and styles a day, about 120 files every
# open, because the phones didn't keep them). Served from the root so it
# covers every page's address. HUB_SW=off sends one that clears what it
# kept and steps aside.
SW_OFF = ''''use strict';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for(const name of await caches.keys()) await caches.delete(name);
  await self.registration.unregister();
})()));
'''

@app.route('/sw.js')
def service_worker():
    if os.environ.get('HUB_SW', '').lower() == 'off':
        body = SW_OFF
    else:
        with open(os.path.join(app.static_folder, 'sw.js'), encoding='utf-8') as f:
            body = f.read()
    resp = Response(body, mimetype='text/javascript')
    resp.headers['Cache-Control'] = 'no-cache'
    resp.headers['Service-Worker-Allowed'] = '/'
    return resp

# The applicants' page (Tim, Dec 17 2026): the Applicant Questionnaire alone,
# no sign-in and none of the hub around it (static/apply.html, apply.js).
_APPLY_HTML = {}

@app.route('/apply', strict_slashes=False)
def serve_apply():
    if BUILD not in _APPLY_HTML:
        with open(os.path.join(app.static_folder, 'apply.html'), encoding='utf-8') as f:
            html = _STAMP_RE.sub(lambda m: f'{m.group(1)}?v={_file_stamp(m.group(2)) or BUILD}"', f.read())
        _APPLY_HTML.clear()
        _APPLY_HTML[BUILD] = html
    resp = Response(_APPLY_HTML[BUILD], mimetype='text/html')
    resp.headers['Cache-Control'] = 'no-cache'
    return resp

# Old addresses that still open their page (page-links.js PL_OLD_PATHS).
OLD_PAGE_PATHS = ('/scoreboard',)

for _path in PAGE_PATHS + OLD_PAGE_PATHS:
    app.add_url_rule(_path, 'page' + _path.replace('/', '_').replace('-', '_'), serve_html, strict_slashes=False)

@app.after_request
def _cache_stamped_static(response):
    v = request.args.get('v')
    if (v and request.path.startswith('/static/') and response.status_code == 200
            and v in (_file_stamp(request.path), BUILD)):
        response.headers['Cache-Control'] = 'public, max-age=31536000, immutable'
    return response

# ===== MANAGER AUTH ROUTES =====

@app.route('/api/manager/login', methods=['POST'])
def manager_login():
    if not _phone_cookie() and not session.get('device'):
        _this_call.phone_id = secrets.token_hex(8)
    who_asks = _guard_who()
    tried = _guard.begin(who_asks)
    if tried['until']:
        return _wait_reply(who_asks, tried['until'])

    data = request.get_json(silent=True)
    pin = data.get('pin', '') if isinstance(data, dict) else ''

    def signed_in(who):
        _guard.right(who_asks, tried)
        return jsonify(_sign_in(who))

    def wrong():
        _guard.wrong(who_asks, tried)
        # Said to everyone past the limit, right PIN or not, so it gives nothing away.
        if not tried['manage']:
            return jsonify({'error': 'That PIN didn’t work. Manager and director PINs are off on this phone for now: use your own clock-in PIN or Google.', 'paused': True}), 401
        return jsonify({'error': 'Incorrect PIN'}), 401

    try:
        stored_hash = db.reference('secure/managerPinHash').get()
        if not stored_hash:
            _guard.right(who_asks, tried)
            return jsonify({'error': 'No manager PIN has been configured yet'}), 500
        if not isinstance(pin, str) or not pin:
            return wrong()

        # The manager PIN and the director PIN open Manage (the director PIN
        # adds the directors-only content). A team member's 6-digit clock-in PIN
        # (ACCOUNTS) signs them in by name with their role and NEVER opens
        # Manage, whatever the role.
        if tried['manage']:
            if check_password_hash(stored_hash, pin):
                _remember_manage_pin('manager', stored_hash, pin)
                return signed_in({'role': 'manager', 'manager': True, 'via': 'pin'})
            director_hash = db.reference(DIRECTOR_PIN_PATH).get()
            if director_hash and check_password_hash(director_hash, pin):
                _remember_manage_pin('director', director_hash, pin)
                return signed_in({'role': 'director', 'manager': True, 'via': 'pin'})
        who = _team_pin_lookup(pin)
    except Exception:
        _guard.right(who_asks, tried)       # the database didn't answer: not a wrong PIN
        raise
    if who:
        return signed_in({'role': who['role'], 'name': who['name'], 'via': 'pin', 'pinKey': who['pinKey']})
    return wrong()

@app.route('/api/manager/locks', methods=['GET', 'POST'])
def manager_locks():
    """Phones waiting after wrong PINs, and letting one try again. A director
    or the Admin Team (Tim, Dec 24 2026), never the shared manager PIN."""
    if not session.get('manager') or not session.get('director'):
        return jsonify({'error': 'Directors and the Admin Team only.'}), 403
    if request.method == 'POST':
        body = request.get_json(silent=True)
        body = body if isinstance(body, dict) else {}
        if body.get('seen'):
            _guard.dismiss()
        elif not _guard.excuse(str(body.get('id') or '')):
            return jsonify({'error': 'That phone isn’t locked out any more.'}), 404
        else:
            print('[SIGN-IN GUARD] a phone was let try again')
    resp = jsonify({'phones': _guard.locked(), 'alert': _guard.alert()})
    resp.headers['Cache-Control'] = 'no-store'
    return resp

@app.route('/api/manager/logout', methods=['POST'])
def manager_logout():
    # {device: true} signs a shared device out too (a director's choice in Manage).
    _sign_out(device_too=bool((request.get_json(silent=True) or {}).get('device')) and bool(session.get('manager')))
    return jsonify({'success': True, 'device': (session.get('device') or {}).get('name')})

@app.route('/api/settings/sign-in', methods=['GET', 'POST'])
def settings_sign_in():
    """Whether every change needs a sign-in (TIM-90): directors turn it on
    in Manage once everyone on the schedule has a PIN on file."""
    if not session.get('manager'):
        return jsonify({'error': 'Directors only.'}), 403
    if request.method == 'POST':
        on = bool((request.get_json(silent=True) or {}).get('requireSignIn'))
        db.reference(SETTINGS_PATH).set(dict(_auth_lists(force=True).get('settings') or {}, requireSignIn=on))
        _auth_changed()
        print(f'[AUTH] sign-in required: {on}')
    return jsonify({'requireSignIn': _require_sign_in()})

# A store device's own page (Tim, Dec 14 2026: "Store devices should return
# to their intended page after two minutes idling. Waste iPad theoretically
# should go back to the waste logging screen, etc."): one of these views,
# kept on the device's record as `page`; the page goes back to it by itself
# (static/js/device-home.js). '' is none: the device stays where it is left.
# static/js/sign-in.js SI_DEVICE_PAGES lists the same (tests/test_device_home.py).
DEVICE_PAGES = ('home', 'positions', 'wastelog', 'timers', 'prepboard', 'zonereset', 'foodsafety')

def _device_page():
    """The page this session's store device goes back to, or ''."""
    dev = session.get('device')
    if not isinstance(dev, dict):
        return ''
    rec = (_auth_lists().get('devices') or {}).get(dev.get('id'))
    page = rec.get('page') if isinstance(rec, dict) else ''
    return page if page in DEVICE_PAGES else ''

@app.route('/api/devices', methods=['GET', 'POST', 'PUT', 'DELETE'])
def devices():
    """Shared store devices (TIM-90): a director makes the device in hand one
    (POST {name, page}): it stays signed in as that device. GET lists them;
    PUT {id, page} sets the page a device goes back to; DELETE {id} removes
    one, which signs it out within a minute."""
    if not session.get('manager'):
        return jsonify({'error': 'Directors only.'}), 403
    ref = db.reference(DEVICES_PATH)
    if request.method == 'PUT':
        body = request.get_json(silent=True) or {}
        did, page = str(body.get('id') or ''), str(body.get('page') or '')
        rec = (_auth_lists(force=True).get('devices') or {}).get(did) if re.fullmatch(r'[0-9a-f]{16}', did) else None
        if not isinstance(rec, dict):
            return jsonify({'error': 'That device is no longer on the list.'}), 404
        if page and page not in DEVICE_PAGES:
            return jsonify({'error': 'Pick one of the pages listed.'}), 400
        db.reference(f'{DEVICES_PATH}/{did}').set(dict(rec, page=page))
        _auth_changed()
    if request.method == 'POST':
        body = request.get_json(silent=True) or {}
        name = re.sub(r'\s+', ' ', str(body.get('name') or '')).strip()[:40]
        if not name:
            return jsonify({'error': 'Name the device, e.g. Kitchen iPad.'}), 400
        page = str(body.get('page') or '')
        did = secrets.token_hex(8)
        db.reference(f'{DEVICES_PATH}/{did}').set({'name': name, 'addedAt': int(time.time()), 'by': _who_name() or 'Director',
                                                    'page': page if page in DEVICE_PAGES else ''})
        _auth_changed()
        session.clear()
        session.permanent = True
        session['device'] = {'id': did, 'name': name}
        print('[AUTH] shared device added')
        return jsonify({'success': True, 'device': name})
    if request.method == 'DELETE':
        did = str((request.get_json(silent=True) or {}).get('id') or '')
        if re.fullmatch(r'[0-9a-f]{16}', did):
            db.reference(f'{DEVICES_PATH}/{did}').delete()
            _auth_changed()
    devs = ref.get() or {}
    return jsonify({'devices': sorted(({'id': k, 'name': v.get('name'), 'addedAt': v.get('addedAt'), 'by': v.get('by'),
                                        'page': v.get('page') if v.get('page') in DEVICE_PAGES else ''}
                                       for k, v in devs.items() if isinstance(v, dict)), key=lambda d: str(d['name']).lower())})

@app.route('/api/team/sign-out-everywhere', methods=['POST'])
def team_sign_out_everywhere():
    """Sign someone out on every phone ({name}): a lost phone, or someone
    who left. Directors and the admin team."""
    if not _turnover_access():
        return jsonify({'error': 'Directors and the admin team only.'}), 403
    name = re.sub(r'\s+', ' ', str((request.get_json(silent=True) or {}).get('name') or '')).strip()
    if not name:
        return jsonify({'error': 'Who?'}), 400
    key = _person_key(name)
    ref = db.reference(f'{SESSION_GEN_PATH}/{key}')
    ref.set(int(ref.get() or 0) + 1)
    _auth_changed()
    print('[AUTH] signed out everywhere')
    return jsonify({'success': True})

@app.route('/api/manager/status', methods=['GET'])
def manager_status():
    manager = bool(session.get('manager'))
    user = session.get('user') if isinstance(session.get('user'), dict) else None
    out = {'isManager': manager, 'isDirector': manager and bool(session.get('director')),
           'isOwner': manager and bool(session.get('owner')),
           'viewAs': _view_as_tier() or False,
           'directorPinSet': manager and bool(db.reference(DIRECTOR_PIN_PATH).get()),
           'user': {k: user.get(k) for k in ('name', 'role', 'via')} if user else None,
           'device': (session.get('device') or {}).get('name') if isinstance(session.get('device'), dict) else None,
           'devicePage': _device_page(),
           'requireSignIn': _require_sign_in()}
    if GOOGLE_CLIENT_ID:
        out['googleClientId'] = GOOGLE_CLIENT_ID   # public by design: the sign-in button needs it
    return jsonify(out)

# ===== ACCOUNTS (Tim, Oct 17 2026) =====
# Who someone is, and what they may see, from one of two sign-ins on the
# PIN screen:
#  - Sign in with Google. The page gets an ID token from Google; the server
#    checks it against GOOGLE_CLIENT_ID. An account at a DIRECTOR_EMAIL_DOMAINS
#    address (cfabuda.com) is a director; ACCOUNT_OWNER_EMAILS are directors
#    who also manage the lists below (Tim); any other address has to be on
#    the Google accounts list (secure/accounts) with a role.
#  - A 6-digit clock-in PIN from the team PIN list (secure/teamPins): the
#    owner uploads name, PIN and role; the PIN is kept as an HMAC with a
#    server-side salt, so the list never holds the PINs themselves. The
#    manager and director PINs keep working beside these.
# Manage and everything behind it is for DIRECTORS AND UP only (Tim, Oct 18
# 2026): a store Google account (director), an owner-listed Google account,
# or the manager and director PINs. A team PIN, whatever its role (Team
# Lead, Trainer, Team Member), signs the person in by name for what we build
# for those roles later; it never opens Manage and never reads private data.
# Their session ends at 3 AM so a shared phone doesn't carry it into the
# next day. The page is told name and role; the server decides what each
# role may read and change.
# A director's own clock-in PIN (Tim, Oct 25 2026: his signed him in as a
# Team Member): a PIN whose name is on the Directors list (Manage →
# Directors, the `directors` setting; the hub's seed until it's edited)
# signs in as a director, Manage included, whatever role the PIN list
# carries. The list is read on every request, so a name taken off it
# changes that person's sign-in at once (_pin_role).
GOOGLE_CLIENT_ID = os.environ.get('GOOGLE_CLIENT_ID', '').strip()
ACCOUNT_OWNER_EMAILS = {e.strip().lower() for e in os.environ.get('ACCOUNT_OWNER_EMAILS', '').split(',') if e.strip()}
DIRECTOR_EMAIL_DOMAINS = {d.strip().lower().lstrip('@') for d in os.environ.get('DIRECTOR_EMAIL_DOMAINS', 'cfabuda.com').split(',') if d.strip()}
ACCOUNTS_PATH = 'secure/accounts'        # {key: {email, name, role, addedAt}}
TEAM_PINS_PATH = 'secure/teamPins'       # {hmac: {name, role, addedAt}}
# On payroll, so on the PIN report, but never in the restaurant (Tim, Dec 18
# 2026: "a label for people that are not in restaurants", Katherine Gomez the
# marketing consultant; the Admin Team keeps its own role). Kept apart from
# the PIN list so a report never wipes it: {profile key: {name, by, at}}.
OUTSIDE_PATH = 'secure/notInRestaurant'
TEAM_PIN_SALT_PATH = 'secure/teamPinSalt'
TEAM_ROLES = ('lead', 'trainer', 'member', 'admin')   # what a team PIN can carry: never Manage
ROLES = ('director',) + TEAM_ROLES
ROLE_LABELS = {'director': 'Director', 'manager': 'Manager PIN', 'lead': 'Team Lead', 'trainer': 'Trainer', 'member': 'Team Member', 'admin': 'Admin Team'}
TEAM_PIN_RE = re.compile(r'^\d{6}$')
GOOGLE_SESSION_DAYS = 30                 # a Google sign-in is checked with Google again after this
TEAM_SESSION_ENDS_HOUR = 3               # a trainer's or team member's sign-in ends at 3 AM store time
_EMAIL_RE = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')

def _email_key(email):
    return hashlib.sha1(email.strip().lower().encode('utf-8')).hexdigest()[:20]

# ===== SIGNED IN UNTIL SIGNED OUT (TIM-90; Tim, Oct 25 2026) =====
# A personal phone stays signed in until someone signs out. What ends a
# session from the server's side, checked on every request (_check_session,
# from a copy of the lists refreshed every AUTH_CACHE_SECONDS):
#  - a clock-in PIN taken off the list or changed (the session keeps which
#    entry it signed in with); a changed role takes effect at once
#  - "sign out everywhere" for someone (secure/sessionGen counts up)
#  - a shared device removed in Manage (secure/devices)
#  - a manager or director PIN after 12 hours (they're shared PINs)
# A shared store device (the kitchen iPad) is signed in once by a director as
# the device, for logging waste, zone resets and the Prep Board without a PIN
# (DEVICE_KEYS). Someone signing in with their own PIN on it gets their own
# access until MANAGE_PIN_HOURS, or ON_DEVICE_IDLE_SECONDS without a tap, and
# then the device is the device again.
SETTINGS_PATH = 'secure/settings'          # {requireSignIn: bool}
SESSION_GEN_PATH = 'secure/sessionGen'     # {person key: n}
DEVICES_PATH = 'secure/devices'            # {id: {name, addedAt, by}}
AUTH_CACHE_SECONDS = 5 * 60   # was 30 s; a change made here is read at once anyway (_auth_changed)
MANAGE_PIN_HOURS = 12
ON_DEVICE_IDLE_SECONDS = 10 * 60
_auth_cache = {'at': 0.0}
_auth_cache_lock = threading.Lock()

def _auth_read():
    """Read the lists at once (not one after another)."""
    paths = {'settings': SETTINGS_PATH, 'pins': TEAM_PINS_PATH, 'gen': SESSION_GEN_PATH, 'devices': DEVICES_PATH,
             'accounts': ACCOUNTS_PATH, 'outside': OUTSIDE_PATH}
    out, threads = {}, []
    def one(name, path):
        try:
            out[name] = db.reference(path).get() or {}
        except Exception as e:
            print(f'[AUTH] {name} not read: {type(e).__name__}')
    for name, path in paths.items():
        t = threading.Thread(target=one, args=(name, path), daemon=True)
        t.start()
        threads.append(t)
    for t in threads:
        t.join(20)
    if len(out) == len(paths):
        with _auth_cache_lock:
            _auth_cache.update(out, at=time.monotonic())
    _auth_cache['busy'] = False

def _auth_lists(force=False):
    """settings, pins, gen and devices. A request never waits on Firebase for
    them once they're in memory: an old copy is used while a fresh one is read
    in the background (every AUTH_CACHE_SECONDS, or at once after a change made
    here). Only the first request after a start, or force, waits."""
    if force or 'settings' not in _auth_cache:
        _auth_read()
    elif time.monotonic() - _auth_cache['at'] > AUTH_CACHE_SECONDS and not _auth_cache.get('busy'):
        _auth_cache['busy'] = True
        threading.Thread(target=_auth_read, daemon=True).start()
    if 'settings' not in _auth_cache:
        return {'settings': {}, 'pins': {}, 'gen': {}, 'devices': {}, 'accounts': {}, 'unread': True}
    return _auth_cache

def _auth_changed():
    """A list changed here: read it again now, so the change counts at once."""
    _auth_read()

def _outside_keys(outside=None):
    """Names marked Not in restaurant, as _turnover_key: on the PIN list (they
    can still sign in) but never counted on the team."""
    rows = _auth_lists().get('outside') if outside is None else outside
    return {_turnover_key(v.get('name')) for v in (rows or {}).values() if isinstance(v, dict) and v.get('name')}

def _require_sign_in():
    settings = _auth_lists().get('settings')
    return isinstance(settings, dict) and bool(settings.get('requireSignIn'))

def _person_key(name):
    return hashlib.sha256(_turnover_key(name).encode()).hexdigest()[:20]

def _sign_in(who):
    """Sets the session for a signed-in person and returns the reply. On a
    shared device the device stays signed in underneath."""
    try:
        _guard.note_good(_connection_key())
    except Exception:
        pass
    role = who.get('role') if who.get('role') in ROLES + ('manager',) else 'member'
    name = str(who.get('name') or '').strip()
    device = session.get('device')
    session.clear()
    session.permanent = True
    if isinstance(device, dict):
        session['device'] = device
        session['userUntil'] = int(time.time()) + ON_DEVICE_IDLE_SECONDS
    # Manage is for directors and up: Google directors, the manager and
    # director PINs, and the Admin Team (the same as a director; Tim, Oct 25
    # 2026). Never Team Lead, Trainer or Team Member.
    manager = role in ('director', 'admin') or (role == 'manager' and bool(who.get('manager')))
    if manager:
        session['manager'] = True
    if role in ('director', 'admin'):
        session['director'] = True
    if who.get('owner') and role == 'director':
        session['owner'] = True
    if who.get('via') == 'pin' and role in ('manager', 'director') and not who.get('pinKey'):
        session['manageUntil'] = int(time.time()) + MANAGE_PIN_HOURS * 3600   # the shared PINs only
    if who.get('pinKey'):
        session['pinKey'] = who['pinKey']
    if who.get('via') == 'google':
        session['googleUntil'] = int(time.time()) + GOOGLE_SESSION_DAYS * 86400
    if name:
        session['gen'] = int((_auth_lists().get('gen') or {}).get(_person_key(name), 0) or 0)
    session['user'] = {'name': name, 'role': role, 'via': who.get('via') or 'pin', 'email': who.get('email') or ''}
    return {'success': True, 'director': role in ('director', 'admin'), 'manager': manager,
            'owner': bool(session.get('owner')), 'viewAs': _view_as_tier() or False, 'role': role, 'roleLabel': ROLE_LABELS[role], 'name': name,
            'device': (device or {}).get('name') if isinstance(device, dict) else None}

# ===== VIEW AS (Tim, Nov 23 2026; every director and the Admin Team, Dec 8 2026) =====
# A look at the hub as a Team Member, Trainer, Team Lead or the Admin Team
# would see it (view-as.js), to check what each level sees. It was Tim's alone
# until Dec 8 2026 ("Can we give all directors, executives, admin and operator
# the View As option?"). Who: the owner's Google sign-in (the operator), a
# director signed in by name (PIN or Google), and the Admin Team. The shared
# manager PIN carries no name, so it has no "me" to come back to: not it.
# Never above your own tier (_view_as_tier): a director looks as any tier,
# the Admin Team as the Admin Team and below, never as a director. It's a
# look only: the page draws as that role, nothing is saved, and the server
# answers its reads with the viewer's own session, so nobody reads more than
# their own sign-in already reads. The only reads asked as someone else are
# Home's per-person ones (_seen_me, /api/me/pea?as=), and every one of them
# is data a director's or the Admin Team's session already holds.
VIEW_AS_ORDER = ('member', 'trainer', 'lead', 'admin', 'director')

def _view_as_tier():
    """'director' or 'admin': the highest tier this sign-in may look as; ''
    when it may not view as anyone."""
    if not session.get('manager') or not session.get('director'):
        return ''
    if session.get('owner'):
        return 'director'
    user = session.get('user') if isinstance(session.get('user'), dict) else {}
    if not str(user.get('name') or '').strip():
        return ''
    return user.get('role') if user.get('role') in ('director', 'admin') else ''

def _may_view_as():
    return bool(_view_as_tier())

def _view_as_within(role):
    """Is `role` at or below this sign-in's own tier?"""
    tier = _view_as_tier()
    return bool(tier) and role in VIEW_AS_ORDER and VIEW_AS_ORDER.index(role) <= VIEW_AS_ORDER.index(tier)

def _sign_out(device_too=False):
    """Signs the person out; a shared device stays the device unless device_too."""
    for k in ('manager', 'director', 'owner', 'user', 'teamEnds', 'manageUntil', 'pinKey', 'gen', 'userUntil', 'googleUntil'):
        session.pop(k, None)
    if device_too:
        session.pop('device', None)

@app.before_request
def _check_session():
    if request.path.startswith('/static/') or not session:
        return
    now = time.time()
    # A sign-in from before Oct 25 2026 still ends at 3 AM, as it was given.
    ends = session.get('teamEnds')
    if isinstance(ends, int) and now > ends and not session.get('manager'):
        _sign_out()
    until = session.get('manageUntil')
    if isinstance(until, int) and now > until:
        _sign_out()
    # A Google sign-in is checked with Google again every GOOGLE_SESSION_DAYS
    # (Tim, Dec 6 2026: active employees only), so a store account that was
    # shut off stops working. One from before Dec 2026 carries no date: it
    # signs in again once.
    user = session.get('user')
    if isinstance(user, dict) and user.get('via') == 'google' and not (isinstance(session.get('googleUntil'), int) and now <= session['googleUntil']):
        _sign_out()
    if session.get('device') and session.get('user'):
        if now > int(session.get('userUntil') or 0):
            _sign_out()                      # back to being the shared device
        elif int(session['userUntil']) - now < ON_DEVICE_IDLE_SECONDS - 60:
            session['userUntil'] = int(now) + ON_DEVICE_IDLE_SECONDS
    lists = _auth_lists()
    if lists.get('unread'):
        # The database hasn't answered since this server started: empty lists
        # are not "taken off the list" (Dec 24 2026: a restart with the
        # database slow signed out every store iPad and phone, for good).
        return
    verdict = _session_verdict(lists)
    if verdict != 'ok':
        # Before ending anyone's sign-in, make sure the lists aren't just old.
        verdict = _session_verdict(_auth_lists(force=True))
    if verdict == 'device':
        _sign_out(device_too=True)
    elif verdict == 'out':
        _sign_out()
    elif verdict == 'role':
        user = session['user']
        _sign_in({'role': _pin_role(lists['pins'][session['pinKey']]), 'name': user.get('name'), 'via': 'pin', 'pinKey': session['pinKey']})

def _session_verdict(lists):
    """'ok', 'device' (the shared device was removed), 'out' (the PIN went or
    changed, or "sign out everywhere"), or 'role' (their role changed)."""
    dev = session.get('device')
    if isinstance(dev, dict) and dev.get('id') not in (lists.get('devices') or {}):
        return 'device'
    user = session.get('user')
    if not isinstance(user, dict):
        return 'ok'
    key = session.get('pinKey')
    if key:
        rec = (lists.get('pins') or {}).get(key)
        if not isinstance(rec, dict) or _turnover_key(rec.get('name')) != _turnover_key(user.get('name')) or rec.get('role') not in TEAM_ROLES:
            return 'out'
        if _pin_role(rec) != user.get('role'):
            return 'role'
    if user.get('name') and int((lists.get('gen') or {}).get(_person_key(user['name']), 0) or 0) != int(session.get('gen', 0) or 0):
        return 'out'
    if user.get('via') == 'google' and not _google_still_listed(user.get('email'), lists.get('accounts') or {}):
        return 'out'
    return 'ok'

def _google_still_listed(email, accounts):
    """A Google sign-in that came in by the owners' list or the hub's Google
    accounts list ends once it's taken off (a store-domain address is the
    store's Google Workspace's to shut off; GOOGLE_SESSION_DAYS covers it)."""
    email = str(email or '').strip().lower()
    if not email or email in ACCOUNT_OWNER_EMAILS or email.rsplit('@', 1)[-1] in DIRECTOR_EMAIL_DOMAINS:
        return True
    rec = accounts.get(_email_key(email)) if isinstance(accounts, dict) else None
    return isinstance(rec, dict) and rec.get('role') in GOOGLE_ROLES and str(rec.get('email') or '').lower() == email

# ===== ACTIVE EMPLOYEES ONLY (Tim, Dec 6 2026) =====
# "Greatly restrict what a non-signed in phone can access to mainly just
# content about Our Why, Training Guides, and other cultural pages ...
# Anything in regards to operational specifics like set ups, sales reports,
# cems, calendars, schedules, these should all be restricted to signed in
# phones." With Require sign-in on (Manage → Team and sign-in), a phone that
# is neither signed in by name, a manager session nor a shared store device
# (secure/devices) is sent only OPEN_KEYS (what Our Why and Home's greeting
# read; Training Guides need no data) and every other /api/ call answers 401,
# except OPEN_API (signing in, and the state calls, which send it only
# OPEN_KEYS). Off, nothing changes. A store device is set up once in Manage,
# so the kitchen iPad and the counter tablet keep working without a PIN.
OPEN_KEYS = ('homeData', 'lxPillars', 'launchMode')
OPEN_API = {'/api/manager/login', '/api/manager/logout', '/api/manager/status', '/api/auth/google',
            '/api/state/load', '/api/state/sync', '/api/state/patch', '/api/state/save', '/api/firebase/write',
            '/api/health/visit',   # Manage → Health's note of a visit's load time: written, never read back
            '/api/health/stuck',   # a page that stopped taking taps says so (stuck-check.js): written, never read back
            '/api/setup-feed', '/api/briefing', '/api/audit',   # read by token, never by a phone (_feed_token_matches)
            '/api/forms/submit'}   # the Applicant Questionnaire (/apply) needs no sign-in; every other form still does (forms_api.py)
OPEN_VERSION_SUFFIX = '~open'   # the cut-down copy's version, so a sign-in hears the whole section

def _locked_out():
    if session.get('manager') or session.get('device'):
        return False
    user = session.get('user') if isinstance(session.get('user'), dict) else {}
    if user.get('name'):
        return False
    return _require_sign_in()

@app.before_request
def _active_employees_only():
    if request.path.startswith('/api/') and request.path not in OPEN_API and _locked_out():
        return jsonify({'error': 'Sign in with your clock-in PIN.', 'signIn': True}), 401

def _who_name():
    """Who a save is from, as the hub writes it on what they did."""
    user = session.get('user') if isinstance(session.get('user'), dict) else {}
    if user.get('name'):
        return user['name']
    if session.get('manager'):
        return 'Director'
    dev = session.get('device')
    return dev.get('name') if isinstance(dev, dict) else ''

# The PIN list is checked against the manager and director PINs, which
# would otherwise shadow (or be mistaken for) a team member's (Tim, Oct 20
# 2026: saving the team's PINs did nothing). Two slow password checks a row
# made a full report take minutes, so each manage PIN's team-PIN key is kept
# when it's typed (a login or set-pin) and checked in an instant; a hash
# without a key yet still gets the slow check.
MANAGE_PIN_KEYS_PATH = 'secure/managePinKeys'   # {manager|director: {hash, key}}
MANAGE_PIN_NAMES = (('manager', 'secure/managerPinHash'), ('director', 'secure/directorPinHash'))

def _remember_manage_pin(name, stored_hash, pin):
    try:
        _keep_manage_pin_key(name, stored_hash, pin)
    except Exception as e:                 # never in the way of a sign-in
        print(f'[PIN] Could not keep the {name} PIN key: {e}')

def _keep_manage_pin_key(name, stored_hash, pin):
    salt = _team_pin_salt(create=True)
    keys = db.reference(MANAGE_PIN_KEYS_PATH).get() or {}
    have = keys.get(name) if isinstance(keys, dict) else None
    key = _team_pin_key(pin, salt)
    if not (isinstance(have, dict) and have.get('hash') == stored_hash and have.get('key') == key):
        db.reference(f'{MANAGE_PIN_KEYS_PATH}/{name}').set({'hash': stored_hash, 'key': key})

def _manage_pin_checker():
    salt = _team_pin_salt()
    keys = db.reference(MANAGE_PIN_KEYS_PATH).get() or {}
    keys = keys if isinstance(keys, dict) else {}
    fast, slow = set(), []
    for name, path in MANAGE_PIN_NAMES:
        h = db.reference(path).get()
        if not h:
            continue
        k = keys.get(name)
        if salt and isinstance(k, dict) and k.get('hash') == h and k.get('key'):
            fast.add(k['key'])
        else:
            slow.append(h)
    return lambda pin: (bool(salt) and _team_pin_key(pin, salt) in fast) or any(check_password_hash(h, pin) for h in slow)

def _team_pin_salt(create=False):
    salt = db.reference(TEAM_PIN_SALT_PATH).get()
    if (not isinstance(salt, str) or len(salt) < 32) and create:
        salt = secrets.token_hex(32)
        db.reference(TEAM_PIN_SALT_PATH).set(salt)
    return salt if isinstance(salt, str) and len(salt) >= 32 else None

def _team_pin_key(pin, salt):
    return hmac.new(salt.encode('ascii'), str(pin).encode('utf-8'), 'sha256').hexdigest()

# The hub's director team until the list is first edited (DIRECTORS_SEED in
# static/js/directors.js; tests/test_directors.py keeps the two the same).
DIRECTORS_SEED = ('Timothy Lane', 'Kianna Ramos', 'Casey Howard')

def _name_key(name):
    """A name for matching across lists: spacing and case folded, accents
    dropped (Levelset and HotSchedules spell some names differently)."""
    flat = ''.join(ch for ch in unicodedata.normalize('NFD', str(name or '')) if not unicodedata.combining(ch))
    return _turnover_key(flat)

def _director_names():
    """The Directors list's names, as keys. The seed when the list was never
    edited (or isn't a list), and when the saved data can't be read."""
    names = None
    try:
        sections = _read_sections()
        if sections:
            names = (sections.get('manager') or {}).get('directors')
    except Exception as e:
        print(f'[AUTH] directors list not read: {type(e).__name__}')
    if not isinstance(names, list):
        names = [{'name': n} for n in DIRECTORS_SEED]
    return {_name_key(d.get('name')) for d in names if isinstance(d, dict) and str(d.get('name') or '').strip()}

def _same_person(a, b):
    """The same person under two spellings, as the page's rnSame
    (right-now.js) has it: the same words, or the same first name with the
    shorter name's last word among the longer one's later words ("Ana Diaz"
    and "Ana Maria Diaz")."""
    x, y = _name_key(a).split(), _name_key(b).split()
    if not x or not y:
        return False
    if x == y:
        return True
    if x[0] != y[0] or len(x) < 2 or len(y) < 2:
        return False
    short, long_ = (x, y) if len(x) <= len(y) else (y, x)
    return short[-1] in long_[1:]

def _leader_names():
    """The hub's leader list (leaderRoster: the Team Leads in Manage →
    Directors' team list, the ones Set Ups and the Leaders page count)."""
    try:
        sections = _read_sections()
        names = (sections.get('manager') or {}).get('leaderRoster') if sections else None
    except Exception as e:
        print(f'[AUTH] leader list not read: {type(e).__name__}')
        names = None
    if not isinstance(names, list):
        return []
    return [str(d.get('name')).strip() for d in names if isinstance(d, dict) and str(d.get('name') or '').strip()]

# ===== ROLE AREAS (Tim, Dec 11 2026) =====
# A Team Lead's focus on the leader list (leaderRoster, Manage → Team and
# sign-in; only directors, the Admin Team and the manager PIN change it) opens
# that role's area of the hub in full: "Dominique Miller and Jacob Cantu to
# have special and full access to the talent page ... and we would want to
# create something similar for each role but let's start with talent". A new
# role's area is one line here and in ROLE_AREAS in sign-in.js (the tests
# check the two match). Never through _turnover_access: the Schedule Builder
# and the people records stay with directors and the Admin Team.
ROLE_AREAS = {'Talent Leader': 'talent'}

def _areas_of(name):
    """The areas the leader list's roles open for this name."""
    if not str(name or '').strip():
        return set()
    try:
        sections = _read_sections()
        roster = (sections.get('manager') or {}).get('leaderRoster') if sections else None
    except Exception as e:
        print(f'[AUTH] leader list not read: {type(e).__name__}')
        roster = None
    out = set()
    for d in roster if isinstance(roster, list) else []:
        if isinstance(d, dict) and _same_person(d.get('name'), name):
            out |= {ROLE_AREAS[r] for r in (d.get('roles') or []) if isinstance(r, str) and r in ROLE_AREAS}
    return out

def _area_lead(area):
    """A Team Lead signed in by name whose leader role opens this area."""
    user = session.get('user') if isinstance(session.get('user'), dict) else {}
    return user.get('role') == 'lead' and bool(user.get('name')) and area in _areas_of(user.get('name'))

def _talent_access():
    """New Hires in full: directors, the Admin Team, the manager PIN, and a
    Talent Leader."""
    return _turnover_access() or _area_lead('talent')

def _team_role(rec):
    """A PIN list record's team role. Someone on the leader list is a Team
    Lead whatever the PIN list carries (Tim, Oct 27 2026: leads marked Team
    Lead on the team list signed in as Team Members; each PIN report upload
    had set them back). An Admin Team role stays as it is."""
    role = rec.get('role')
    if role in ('member', 'trainer') and any(_same_person(rec.get('name'), n) for n in _leader_names()):
        return 'lead'
    return role

def _pin_role(rec):
    """What a PIN list record signs in as: a director when the name is on
    the Directors list, else its team role (_team_role)."""
    return 'director' if _name_key(rec.get('name')) in _director_names() else _team_role(rec)

def _team_pin_lookup(pin):
    if not TEAM_PIN_RE.match(str(pin)):
        return None
    salt = _team_pin_salt()
    if not salt:
        return None
    key = _team_pin_key(pin, salt)
    rec = db.reference(f'{TEAM_PINS_PATH}/{key}').get()
    if isinstance(rec, dict) and rec.get('name') and rec.get('role') in TEAM_ROLES:
        return {'name': str(rec['name']), 'role': _pin_role(rec), 'pinKey': key}
    return None

def _google_role(email):
    """The role for a verified Google address, or None when it isn't welcome."""
    email = email.strip().lower()
    domain = email.rsplit('@', 1)[-1]
    if email in ACCOUNT_OWNER_EMAILS:
        return {'role': 'director', 'owner': True}
    rec = db.reference(f'{ACCOUNTS_PATH}/{_email_key(email)}').get()
    # Listed addresses are directors or the Admin Team (Manage is for both);
    # a record from an earlier build with a team role still isn't let in.
    listed = isinstance(rec, dict) and rec.get('role') in GOOGLE_ROLES and str(rec.get('email') or '').lower() == email
    if listed and rec.get('role') == 'admin':
        return {'role': 'admin', 'name': rec.get('name') or ''}
    if domain in DIRECTOR_EMAIL_DOMAINS:
        return {'role': 'director'}
    if listed:
        return {'role': 'director', 'name': rec.get('name') or ''}
    return None

# The Admin Team on a Google sign-in (Dec 18 2026: the Admin Team asked to
# edit Points "like the artifact"; a store address signed them in as a
# director, and Points is the Admin Team's to change, directors read only).
# A Google sign-in whose name is an Admin Team member's on the PIN list signs
# in as the Admin Team, under the PIN list's name, as their PIN would. The
# owner stays the owner, and someone the Directors list names stays a director.
GOOGLE_ROLES = ('director', 'admin')

def _admin_team_name(name):
    """The PIN list's name for the Admin Team member called `name`, else ''."""
    if not str(name or '').strip():
        return ''
    for rec in (_auth_lists().get('pins') or {}).values():
        if isinstance(rec, dict) and rec.get('role') == 'admin' and rec.get('name') and _same_person(rec.get('name'), name) and _pin_role(rec) == 'admin':
            return str(rec['name'])
    return ''

@app.route('/api/auth/google', methods=['POST'])
def auth_google():
    if _tries_spent('google'):
        return jsonify({'error': 'Too many tries. Wait a minute, then try again.'}), 429
    if not GOOGLE_CLIENT_ID:
        return jsonify({'error': 'Google sign-in isn’t set up on the server yet.'}), 400
    credential = (request.get_json(silent=True) or {}).get('credential')
    if not isinstance(credential, str) or not credential:
        return jsonify({'error': 'No sign-in received.'}), 400
    try:
        claims = id_token.verify_oauth2_token(credential, google_requests.Request(), GOOGLE_CLIENT_ID, clock_skew_in_seconds=10)
    except ValueError:
        _tried('google')
        return jsonify({'error': 'Google didn’t confirm that sign-in. Try again.'}), 401
    except Exception as e:
        print(f"[GOOGLE SIGN-IN ERROR] {type(e).__name__}")
        return jsonify({'error': 'Couldn’t reach Google to check the sign-in.'}), 502
    email = str(claims.get('email') or '').strip().lower()
    if not email or not claims.get('email_verified'):
        _tried('google')
        return jsonify({'error': 'That Google account’s email isn’t verified.'}), 401
    who = _google_role(email)
    if not who:
        _tried('google')
        return jsonify({'error': 'That Google account isn’t on the hub’s list. Ask Tim to add it.'}), 403
    name = str(claims.get('name') or who.get('name') or email.split('@')[0]).strip()
    if who['role'] == 'director' and not who.get('owner'):
        admin = _admin_team_name(who.get('name')) or _admin_team_name(name)
        if admin:
            who = {'role': 'admin', 'name': admin}
    print(f"[SIGN-IN] google {who['role']}")
    return jsonify(_sign_in(dict(who, name=who.get('name') or name, email=email, via='google')))

def _owner_only():
    if not session.get('manager') or not session.get('owner'):
        return jsonify({'error': 'Only the hub’s owner can change accounts.'}), 403
    return None

def _accounts_out():
    accounts = db.reference(ACCOUNTS_PATH).get() or {}
    pins = db.reference(TEAM_PINS_PATH).get() or {}
    google = sorted(({'email': v.get('email'), 'name': v.get('name') or '', 'role': v.get('role'), 'addedAt': v.get('addedAt')}
                     for v in accounts.values() if isinstance(v, dict)), key=lambda a: str(a['email']))
    team = sorted(({'name': v.get('name'), 'role': v.get('role'), 'addedAt': v.get('addedAt')} for v in pins.values() if isinstance(v, dict)),
                  key=lambda a: str(a['name']).lower())
    return {'google': google, 'pins': team, 'owners': sorted(ACCOUNT_OWNER_EMAILS), 'directorDomains': sorted(DIRECTOR_EMAIL_DOMAINS),
            'googleReady': bool(GOOGLE_CLIENT_ID), 'roles': [{'id': r, 'label': ROLE_LABELS[r]} for r in TEAM_ROLES]}

@app.route('/api/accounts', methods=['GET'])
def accounts_get():
    gate = _owner_only()
    if gate:
        return gate
    return jsonify(_accounts_out())

@app.route('/api/accounts/google', methods=['POST', 'DELETE'])
def accounts_google():
    gate = _owner_only()
    if gate:
        return gate
    body = request.get_json(silent=True) or {}
    email = str(body.get('email') or '').strip().lower()
    if not _EMAIL_RE.match(email) or len(email) > 120:
        return jsonify({'error': 'That isn’t an email address.'}), 400
    ref = db.reference(f'{ACCOUNTS_PATH}/{_email_key(email)}')
    if request.method == 'DELETE':
        ref.delete()
    else:
        # A listed Google account is a director, or the Admin Team when the
        # owner says so (executive and operator permissions come later).
        role = 'admin' if body.get('role') == 'admin' else 'director'
        ref.set({'email': email, 'name': str(body.get('name') or '').strip()[:80], 'role': role, 'addedAt': int(time.time())})
    return jsonify(dict(_accounts_out(), success=True))

def _profiles_follow_pins(before, after):
    """Someone added by hand (Add a team member) whom the store's report
    spells another way keeps their profile: the same PIN is the same person,
    so the hire date and birthday move to the report's spelling, unless that
    name already has a profile. Never fails the PIN save it follows."""
    try:
        moved = 0
        for k, v in (after or {}).items():
            b = (before or {}).get(k)
            if not (isinstance(v, dict) and isinstance(b, dict) and b.get('name') and v.get('name')):
                continue
            if _turnover_key(b.get('name')) == _turnover_key(v.get('name')):
                continue
            old_ref = db.reference(f'{PROFILES_PATH}/{_profile_key(b.get("name"))}')
            new_ref = db.reference(f'{PROFILES_PATH}/{_profile_key(v.get("name"))}')
            had = old_ref.get()
            if isinstance(had, dict) and not new_ref.get():
                new_ref.set(dict(had, name=v.get('name')))
                old_ref.delete()
                moved += 1
        if moved:
            _profiles_changed()
            print(f'[TEAM] {moved} profile(s) followed a renamed PIN')
    except Exception as e:
        print(f'[TEAM] profiles not moved after the PIN report: {type(e).__name__}')


@app.route('/api/accounts/pins', methods=['POST', 'DELETE'])
def accounts_pins():
    """Replace or add to the team PIN list (POST {rows: [{name, pin, role}],
    replace}); remove one person (DELETE {name}). The PINs themselves are
    never stored or echoed."""
    gate = _owner_only()
    if gate:
        return gate
    body = request.get_json(silent=True) or {}
    ref = db.reference(TEAM_PINS_PATH)
    if request.method == 'DELETE':
        name = str(body.get('name') or '').strip().lower()
        pins = dict(ref.get() or {})
        gone = [k for k, v in pins.items() if isinstance(v, dict) and str(v.get('name') or '').strip().lower() == name]
        for k in gone:
            db.reference(f'{TEAM_PINS_PATH}/{k}').delete()
        if gone:
            _turnover_after_pins(pins, {k: v for k, v in pins.items() if k not in gone}, source='pin-removed')
            _auth_changed()
        return jsonify(dict(_accounts_out(), success=True, removed=len(gone)))
    rows = body.get('rows')
    if not isinstance(rows, list) or not rows or len(rows) > 500:
        return jsonify({'error': 'Send the list as rows of name, PIN and role.'}), 400
    salt = _team_pin_salt(create=True)
    before = dict(ref.get() or {})
    is_manage_pin = _manage_pin_checker()
    clean, skipped, seen = {}, [], set()
    # A role set by hand (the team list) stays when the report names none.
    held = {_turnover_key(v.get('name')): v.get('role') for v in before.values() if isinstance(v, dict) and v.get('name') and v.get('role') in TEAM_ROLES}
    # The same PIN is the same person, whatever the report now calls them
    # (Dec 3 2026: a report spelled ten names with a nickname in brackets).
    held_pin = {k: v.get('role') for k, v in before.items() if isinstance(v, dict) and v.get('role') in TEAM_ROLES}
    # Someone logged as left stays off, even if the store's report still has
    # them (it can lag); a director brings them back with Set PIN.
    # Someone who gave notice is still on the report until their last day.
    left = {k: v for k, v in _departed(db.reference(TURNOVER_PATH).get() or {}, before).items() if v['lastDay'] < _turnover_today()}
    directors = 0
    for i, r in enumerate(rows):
        if not isinstance(r, dict):
            skipped.append(f'row {i + 1}: not a row')
            continue
        name = str(r.get('name') or '').strip()[:80]
        pin = str(r.get('pin') or '').strip()
        role = str(r.get('role') or 'member').strip().lower()
        role = {'team member': 'member', 'tm': 'member', 'team lead': 'lead', 'team leader': 'lead', 'tl': 'lead', 'admin team': 'admin'}.get(role, role)
        if not name:
            skipped.append(f'row {i + 1}: no name')
        elif not TEAM_PIN_RE.match(pin):
            skipped.append(f'{name}: the PIN isn’t 6 digits')
        elif role == 'director':
            directors += 1
            skipped.append(f'{name}: directors sign in with Google or the director PIN; a clock-in PIN signs in as a director only once the name is on the Directors list in Manage, with the PIN on file from Profiles')
        elif role not in TEAM_ROLES:
            skipped.append(f'{name}: role “{r.get("role")}” isn’t one of Team Member, Trainer, Team Lead, Admin Team')
        elif _turnover_key(name) in left:
            skipped.append(f'{name}: logged as left ({left[_turnover_key(name)]["lastDay"]}); set their PIN in Profiles to bring them back')
        elif pin in seen:
            skipped.append(f'{name}: the same PIN as someone else in the list')
        elif _team_pin_key(pin, salt) not in before and is_manage_pin(pin):   # one already on the list was checked when added
            skipped.append(f'{name}: that PIN is the manager or director PIN')
        else:
            seen.add(pin)
            key = _team_pin_key(pin, salt)
            if r.get('roleSaid') is False and (held_pin.get(key) or held.get(_turnover_key(name))):
                role = held_pin.get(key) or held[_turnover_key(name)]
            clean[key] = {'name': name, 'role': role, 'addedAt': int(time.time())}
    if body.get('replace'):
        ref.set(clean)
        after = clean
    else:
        if clean:
            ref.update(clean)
        after = dict(before, **clean)
    # The whole report replaces the list: whoever dropped off it left.
    _turnover_after_pins(before, after, source='pin-report' if body.get('replace') else '',
                         directors=directors if body.get('replace') else None)
    _profiles_follow_pins(before, after)
    _auth_changed()
    return jsonify(dict(_accounts_out(), success=True, added=len(clean), skipped=skipped))

PIN_REPORT_MAX_BYTES = 5 * 1024 * 1024

# ===== TEAM HEADCOUNT AND DEPARTURES =====
# Ashley on the admin team (TIM-81, Oct 20 2026): the real number on the team,
# who left most recently, quit or let go, and why. The team is the clock-in
# PIN list (the store's PIN report: everyone with a PIN is on payroll), plus
# the directors the last full report named. Each change to the list records
# the day's count; whoever drops off a full report, or has their PIN removed,
# waits as a departure to explain. Departures can also be logged by hand.
# Why someone left is an HR record: it is kept here, outside the page's
# shared data and every export, and only a director (any manager session) or
# an Admin Team sign-in reads or writes it.
TURNOVER_PATH = 'secure/teamTurnover'     # {counts: {iso: {...}}, departures: {id: {...}}, hires: {key: {name, date}}}
DEPARTURE_TYPES = {'quit': 'Quit', 'let-go': 'Let go', 'no-show': 'No-call / no-show', 'moved': 'School or moved',
                   'transfer': 'Transfer', 'other': 'Other'}
REHIRE_CHOICES = ('yes', 'no', 'unsure')
TURNOVER_COUNTS_KEPT = 400
# Team profiles (TIM-82): per person, the food handler permit's expiry, hire
# date, birthday (minors) and notes. Same keeping and access as above.
PROFILES_PATH = 'secure/teamProfiles'     # {key: {name, permitExpires, hireDate, birthday, notes, by, at}}
PROFILES_CACHE_SECONDS = 5 * 60
_profiles_cache = {'data': None, 'at': 0.0, 'src': None}

def _profiles_all():
    """Every Our Team profile, for the pages that only read them (Home's
    badges and new hires, the Me page). Kept PROFILES_CACHE_SECONDS, and
    dropped when a profile is saved here (Dec 3 2026: each Home opened read
    the whole list from the database). Treat it as read-only."""
    got, at = _profiles_cache['data'], _profiles_cache['at']
    if got is None or time.monotonic() - at > PROFILES_CACHE_SECONDS or _profiles_cache['src'] is not db.reference:
        got = db.reference(PROFILES_PATH).get()
        got = got if isinstance(got, dict) else {}
        _profiles_cache.update(data=got, at=time.monotonic(), src=db.reference)   # src: a test's database is its own
    return got

def _profiles_changed():
    _profiles_cache.update(data=None, at=0.0)
    _training_now_cache.update(data=None, at=0.0)

_turnover_kept = {'data': None, 'at': 0.0, 'src': None}

def _turnover_all():
    """The departure log, for the pages that only read it (who is in
    training). Kept like _profiles_all, dropped when it is written here.
    Treat it as read-only."""
    got, at = _turnover_kept['data'], _turnover_kept['at']
    if got is None or time.monotonic() - at > PROFILES_CACHE_SECONDS or _turnover_kept['src'] is not db.reference:
        got = db.reference(TURNOVER_PATH).get()
        got = got if isinstance(got, dict) else {}
        _turnover_kept.update(data=got, at=time.monotonic(), src=db.reference)
    return got

def _turnover_changed():
    _turnover_kept.update(data=None, at=0.0)
    _training_now_cache.update(data=None, at=0.0)
PROFILE_DATES = ('permitExpires', 'hireDate', 'birthday')
_turnover_lock = threading.Lock()


def _turnover_today():
    return datetime.now(levelset_sync.STORE_TZ).date().isoformat()


_firebase_pool = ThreadPoolExecutor(max_workers=4)


def _firebase_get_all(*paths):
    """Read several Firebase paths at once: the time of one trip, not one per
    path. A failed read raises, as a single read would."""
    return [f.result() for f in [_firebase_pool.submit(lambda p=p: db.reference(p).get()) for p in paths]]


def _turnover_key(name):
    return re.sub(r'\s+', ' ', str(name or '')).strip().lower()


def _turnover_access():
    if session.get('manager'):
        return True
    user = session.get('user') or {}
    return user.get('role') == 'admin'


def _turnover_after_pins(before, after, source, directors=None):
    """Record the day's headcount after the PIN list changed and, for a full
    report or a removed PIN (source), the people who dropped off it. Never
    fails the PIN save it follows."""
    try:
        outside = _outside_keys()
        names = lambda pins: {_turnover_key(v.get('name')): v for v in (pins or {}).values()
                              if isinstance(v, dict) and v.get('name') and _turnover_key(v.get('name')) not in outside}
        old, new = names(before), names(after)
        # A PIN on both lists is the same person under a new spelling: never
        # someone who left plus a new hire (Dec 3 2026: "Dulce (Valeria)
        # Delgado Garza" read as joining and "Dulce Delgado Garza" as leaving).
        renamed = {}
        for k, v in (after or {}).items():
            b = (before or {}).get(k)
            if isinstance(v, dict) and isinstance(b, dict) and b.get('name') and v.get('name') \
                    and _turnover_key(b.get('name')) != _turnover_key(v.get('name')):
                renamed[_turnover_key(b.get('name'))] = _turnover_key(v.get('name'))
        renamed_to = set(renamed.values())
        with _turnover_lock:
            ref = db.reference(TURNOVER_PATH)
            data = ref.get() or {}
            counts = data.get('counts') or {}
            departures = data.get('departures') or {}
            hires = data.get('hires') or {}
            today = _turnover_today()
            last = counts[max(counts)] if counts else {}
            if directors is None:
                directors = int(last.get('directors') or 0)
            by_role = Counter(v.get('role') or 'member' for v in new.values())
            left = [old[k] for k in old if k not in new and k not in renamed] if source else []
            joined = [new[k] for k in new if k not in old and k not in renamed_to] if old else []
            prev = counts.get(today) or {}
            counts[today] = {'total': len(new) + directors, 'team': len(new), 'directors': directors,
                             'byRole': dict(by_role), 'joined': int(prev.get('joined') or 0) + len(joined),
                             'left': int(prev.get('left') or 0) + len(left), 'at': int(time.time())}
            for k in sorted(counts)[:-TURNOVER_COUNTS_KEPT]:
                counts.pop(k)
            for v in joined:
                hires[secrets.token_hex(5)] = {'name': v.get('name'), 'role': v.get('role') or 'member', 'date': today}
            # A rename carries a hire logged under the old spelling over to
            # the new one. One logged under a name with a nickname in brackets
            # came from reading the report wrong (Dec 3 2026): it was the same
            # person under their schedule name, so it goes.
            new_names = {_turnover_key(v.get('name')): v.get('name') for v in (after or {}).values() if isinstance(v, dict) and v.get('name')}
            for hk in list(hires):
                h = hires[hk]
                k = _turnover_key(h.get('name')) if isinstance(h, dict) else ''
                if k in renamed:
                    if '(' in k:
                        hires.pop(hk)
                    else:
                        h['name'] = new_names.get(renamed[k], h.get('name'))
            # Still waiting to be explained but back on the list: a false alarm.
            for d in departures.values():
                if isinstance(d, dict) and d.get('status') == 'pending' and _turnover_key(d.get('name')) in new:
                    d.update(status='dismissed', note='back on the PIN list')
            open_names = {_turnover_key(d.get('name')) for d in departures.values() if isinstance(d, dict) and d.get('status') == 'pending'}
            # Off the list after giving notice: already logged, nothing to explain.
            open_names |= {_turnover_key(d.get('name')) for d in departures.values() if isinstance(d, dict) and d.get('status') == 'logged' and d.get('notice')}
            for v in left:
                if _turnover_key(v.get('name')) in open_names:
                    continue
                departures[secrets.token_hex(6)] = {'name': v.get('name'), 'role': v.get('role') or 'member', 'status': 'pending',
                                                    'source': source, 'noticed': today, 'at': int(time.time())}
            ref.set({'counts': counts, 'departures': departures, 'hires': hires})
            _turnover_changed()
        if left or joined:
            print(f"[TEAM] {len(new) + directors} on the team; {len(left)} left, {len(joined)} joined")
    except Exception as e:
        print(f"[TEAM] couldn’t record the headcount: {type(e).__name__}")


def _departed(data, pins):
    """Who has left, or is leaving (Tim, Oct 25 2026): a logged departure for
    someone no longer on the PIN list, or one who gave notice and is still on
    it until their last day (`notice`, Oct 26), {name key: {name, lastDay}}.
    A director who puts a PIN on file for someone who left has brought them
    back. The page counts them gone only after lastDay (teamHasLeft)."""
    out = {}
    for d in ((data or {}).get('departures') or {}).values():
        if isinstance(d, dict) and d.get('status') == 'logged' and d.get('name'):
            k = _turnover_key(d['name'])
            if (_pins_of(pins, d['name'], since=d.get('at')) and not d.get('notice')):
                continue                   # a PIN put on file since they left: brought back (a new hire, the hub's way)
            if k not in out or (d.get('lastDay') or '') > out[k]['lastDay']:
                out[k] = {'name': d['name'], 'lastDay': d.get('lastDay') or ''}
    return out

def _pins_of(pins, name, since=None):
    """The PIN list's records for a name, under any spelling (_same_person:
    "Ana Diaz" / "Ana Maria Diaz"; Tim, Oct 30 2026: a departure logged
    under another spelling left the PIN, and them, on Our Team). With
    `since`, only PINs put on file after that time (a rehire)."""
    out = {}
    for k, v in (pins or {}).items():
        if isinstance(v, dict) and v.get('name') and _same_person(v.get('name'), name):
            if since is None or (v.get('addedAt') or 0) >= since:
                out[k] = v
    return out

def _pin_due(d, today, pins):
    """A logged departure whose last day has passed, with a PIN still on the
    list from before it was logged: the PIN comes off (the sweep)."""
    if not (isinstance(d, dict) and d.get('status') == 'logged' and (d.get('lastDay') or '') < today):
        return False
    at = d.get('at') or 0
    return any((v.get('addedAt') or 0) < at for v in _pins_of(pins, d.get('name')).values())

def _notice_due(d, today):
    return isinstance(d, dict) and d.get('status') == 'logged' and bool(d.get('notice')) and (d.get('lastDay') or '') < today

def _departures_sweep(data):
    """Someone who gave notice comes off the clock-in PIN list the day after
    their last day (Tim, Oct 26 2026), which signs them out; so does anyone
    logged as left whose PIN is still on the list from before (Tim, Oct 30
    2026: a departure logged under another spelling of the name left them on
    Our Team). A PIN put on file after the departure was logged is a rehire
    and stays. Runs when a signed-in page asks for the team's names, or Our
    Team opens: `data` is the departures as just read, so most calls cost
    nothing. True if a PIN came off."""
    today = _turnover_today()
    deps = ((data or {}).get('departures') or {}).values()
    if not any(_notice_due(d, today) for d in deps) and not any(_pin_due(d, today, _auth_lists().get('pins') or {}) for d in deps):
        return False
    changed = False
    with _turnover_lock:
        ref = db.reference(TURNOVER_PATH)
        fresh = ref.get() or {}
        departures = fresh.get('departures') or {}
        pins = db.reference(TEAM_PINS_PATH).get() or {}
        for d in departures.values():
            if not (_notice_due(d, today) or _pin_due(d, today, pins)):
                continue
            stash = dict(d.get('pin') or {}) if isinstance(d.get('pin'), dict) else {}
            at = d.get('at') or 0
            for k, v in _pins_of(pins, d.get('name')).items():
                if k not in stash and (v.get('addedAt') or 0) < at:
                    db.reference(f'{TEAM_PINS_PATH}/{k}').delete()
                    pins.pop(k, None)
                    stash[k] = v
                    changed = True
            d.pop('notice', None)
            if stash:
                d['pin'] = stash
        fresh['departures'] = departures
        ref.set(fresh)
        _turnover_changed()
    if changed:
        print('[TEAM] a last day passed; their PIN is off the list')
        _auth_changed()                    # their sign-ins end now
    return changed

def _turnover_out():
    # The three reads at once, not one after another (Our Team opened slowly;
    # Tim, Oct 22 2026).
    data, pins, profiles = _firebase_get_all(TURNOVER_PATH, TEAM_PINS_PATH, PROFILES_PATH)
    if _departures_sweep(data or {}):
        data, pins, profiles = _firebase_get_all(TURNOVER_PATH, TEAM_PINS_PATH, PROFILES_PATH)
    data, pins, profiles = data or {}, pins or {}, profiles or {}
    counts = data.get('counts') or {}
    last = counts[max(counts)] if counts else {}
    outside = _outside_keys()
    everyone = [{'name': v.get('name'), 'role': v.get('role') or 'member'} for v in pins.values() if isinstance(v, dict) and v.get('name')]
    team = [p for p in everyone if _turnover_key(p['name']) not in outside]
    away = sorted((dict(p, outside=True) for p in everyone if _turnover_key(p['name']) in outside), key=lambda p: _turnover_key(p['name']))
    directors = int(last.get('directors') or 0)
    # A departure keeps the PIN it took off the list (to put back if it was
    # logged by mistake); that never leaves the server.
    departures = sorted(({**{f: x for f, x in v.items() if f != 'pin'}, 'id': k} for k, v in (data.get('departures') or {}).items() if isinstance(v, dict)),
                        key=lambda d: (d.get('lastDay') or d.get('noticed') or '', d.get('at') or 0), reverse=True)
    hires = sorted((v for v in (data.get('hires') or {}).values() if isinstance(v, dict)), key=lambda h: h.get('date') or '', reverse=True)
    return {'now': {'total': len(team) + directors, 'team': len(team), 'directors': directors,
                    'byRole': dict(Counter(p['role'] for p in team))},
            'counts': [dict(v, date=k) for k, v in sorted(counts.items())],
            'departures': departures, 'hires': hires[:200],
            'names': sorted(p['name'] for p in team),
            'departed': sorted(_departed(data, pins).values(), key=lambda d: d['name']),
            'team': sorted(team, key=lambda p: _turnover_key(p['name'])) + away,
            'types': [{'id': k, 'label': v} for k, v in DEPARTURE_TYPES.items()],
            'profiles': sorted((v for v in profiles.values() if isinstance(v, dict) and v.get('name')),
                               key=lambda p: _turnover_key(p['name']))}


def _profile_key(name):
    return hashlib.sha256(_turnover_key(name).encode()).hexdigest()[:20]


@app.route('/api/team/profiles/read', methods=['POST'])
def team_profiles_read():
    """A spreadsheet of permit dates (Tim, Oct 20 2026): read into rows of name
    and dates for the page to check before saving (/api/team/profiles/bulk).
    Nothing from the file is kept or logged."""
    if not _turnover_access():
        return jsonify({'error': 'Directors and the admin team only.'}), 403
    f = request.files.get('file')
    if not f:
        return jsonify({'error': 'Pick the spreadsheet first.'}), 400
    data = f.read(PIN_REPORT_MAX_BYTES + 1)
    if len(data) > PIN_REPORT_MAX_BYTES:
        return jsonify({'error': 'That file is over 5 MB.'}), 413
    try:
        out = read_permit_sheet(data, f.filename or '')
    except PermitSheetError as e:
        return jsonify({'error': str(e)}), 400
    except Exception as e:
        print(f"[PERMIT SHEET] couldn’t read: {type(e).__name__}")
        return jsonify({'error': 'Couldn’t read that spreadsheet.'}), 400
    resp = jsonify(out)
    resp.headers['Cache-Control'] = 'no-store'
    return resp


@app.route('/api/team/profiles/bulk', methods=['POST'])
def team_profiles_bulk():
    """Save the checked rows of a permit spreadsheet ({rows: [{name,
    permitExpires?, hireDate?, birthday?}]}): each date given is set on the
    person's profile; nothing else on it changes."""
    if not _turnover_access():
        return jsonify({'error': 'Directors and the admin team only.'}), 403
    rows = (request.get_json(silent=True) or {}).get('rows')
    if not isinstance(rows, list) or not rows or len(rows) > 1000:
        return jsonify({'error': 'Nothing to save.'}), 400
    by = str((session.get('user') or {}).get('name') or ('Director' if session.get('manager') else '')).strip()[:80]
    ref = db.reference(PROFILES_PATH)
    profiles = dict(ref.get() or {})
    changes = {}
    for r in rows:
        if not isinstance(r, dict):
            continue
        name = re.sub(r'\s+', ' ', str(r.get('name') or '')).strip()[:80]
        dates = {k: str(r.get(k) or '').strip() for k in PROFILE_DATES}
        dates = {k: v for k, v in dates.items() if re.fullmatch(r'\d{4}-\d{2}-\d{2}', v)}
        if not name or not dates:
            continue
        key = _profile_key(name)
        old = profiles.get(key) if isinstance(profiles.get(key), dict) else {}
        changes[key] = dict(old, name=old.get('name') or name, **dates, by=by, at=int(time.time()))
    # Only these people's profiles are written, so a profile saved meanwhile stays.
    if changes:
        ref.update(changes)
        _profiles_changed()
    saved = len(changes)
    print(f"[TEAM] permit sheet: {saved} profiles updated")
    resp = jsonify(dict(_turnover_out(), success=True, saved=saved))
    resp.headers['Cache-Control'] = 'no-store'
    return resp


@app.route('/api/team/profiles', methods=['POST'])
def team_profiles():
    """Save one person's profile ({name, permitExpires, hireDate, birthday,
    notes}; a blank date clears it). {name, remove: true} deletes it."""
    if not _turnover_access():
        return jsonify({'error': 'Directors and the admin team only.'}), 403
    body = request.get_json(silent=True) or {}
    name = re.sub(r'\s+', ' ', str(body.get('name') or '')).strip()[:80]
    if not name:
        return jsonify({'error': 'Whose profile?'}), 400
    ref = db.reference(f'{PROFILES_PATH}/{_profile_key(name)}')
    if body.get('remove'):
        ref.delete()
    else:
        rec = {'name': name}
        for k in PROFILE_DATES:
            v = str(body.get(k) or '').strip()
            if v and not re.fullmatch(r'\d{4}-\d{2}-\d{2}', v):
                return jsonify({'error': 'Dates as year-month-day.'}), 400
            if v:
                rec[k] = v
        notes = str(body.get('notes') or '').strip()[:1500]
        if notes:
            rec['notes'] = notes
        # The onboarding answers (onboarding.py) aren't on this form: kept.
        had = ref.get()
        for k in ('scheduleName', 'training', 'trainingDone', 'onboarded'):
            if isinstance(had, dict) and k in had:
                rec[k] = had[k]
        rec['by'] = str((session.get('user') or {}).get('name') or ('Director' if session.get('manager') else '')).strip()[:80]
        rec['at'] = int(time.time())
        ref.set(rec)
    _profiles_changed()
    resp = jsonify(dict(_turnover_out(), success=True))
    resp.headers['Cache-Control'] = 'no-store'
    return resp


# ===== PAY RATE (Tim, Dec 18-19 2026) =====
# A person's pay rate on their profile's HR file, with a dated history
# (effective date and reason). "Let's do just directors and up for now until
# we finalize who is at what pay rate. I don't want them to see an inaccurate
# number": a director signed in (by name, the director PIN or Google) or the
# owner reads and writes it; never the Admin Team, the shared manager PIN or
# the person themselves. Kept under its own path, never in teamProfiles (which
# goes to the Admin Team with the headcount) and never a saved-state section.
PAY_PATH = 'secure/payRates'      # {profileKey: {entryId: {name, cents, effective, reason, note, by, at, line, step, scale, review, passed}}}
PAY_SCALE_PATH = 'secure/payScale'   # {rates: {line: {start, cert}}, by, at, periods: {start, days}}: pay_scale.py
PAY_REASONS = ('Hired', 'Raise', 'Certified', 'Certification removed', 'Promotion', 'Pay scale', 'Correction', 'Other')
PAY_MAX_CENTS = 20000             # $200.00 an hour: anything above is a typo


def _pay_access():
    if not session.get('manager') or not session.get('director'):
        return False
    if session.get('owner'):
        return True
    user = session.get('user') if isinstance(session.get('user'), dict) else {}
    return user.get('role') == 'director'


def _pay_entries(name):
    return _pay_sorted(db.reference(f'{PAY_PATH}/{_profile_key(name)}').get())


def _pay_sorted(raw):
    raw = raw if isinstance(raw, dict) else {}
    out = [dict({k: v for k, v in e.items() if k in ('cents', 'effective', 'reason', 'note', 'by', 'at', 'line', 'step', 'scale', 'review', 'passed')}, id=i)
           for i, e in raw.items() if isinstance(e, dict) and isinstance(e.get('cents'), int)]
    # Newest effective date first; the same day, the later entry first.
    out.sort(key=lambda e: (str(e.get('effective') or ''), int(e.get('at') or 0)), reverse=True)
    return out


def _pay_current(entries, today):
    """The rate in force today: the latest entry whose date has come. One
    dated ahead (next pay period) waits as `next`."""
    now = next((e for e in entries if str(e.get('effective') or '') <= today), None)
    ahead = [e for e in entries if str(e.get('effective') or '') > today]
    return now, (ahead[-1] if ahead else None)


@app.route('/api/team/pay', methods=['GET', 'POST'])
def team_pay():
    if not _pay_access():
        return jsonify({'error': 'Directors only.'}), 403
    body = request.get_json(silent=True) or {} if request.method == 'POST' else {}
    name = re.sub(r'\s+', ' ', str((body.get('name') if request.method == 'POST' else request.args.get('name')) or '')).strip()[:80]
    if not name:
        return jsonify({'error': 'Whose pay rate?'}), 400
    base = f'{PAY_PATH}/{_profile_key(name)}'
    if request.method == 'POST':
        if body.get('remove'):
            eid = str(body.get('id') or '')
            if not re.fullmatch(r'[A-Za-z0-9_-]{6,40}', eid):
                return jsonify({'error': 'Which entry?'}), 400
            db.reference(base).update({eid: None})   # None deletes the one entry
            print('[PAY] entry removed')
        else:
            try:
                cents = int(round(float(str(body.get('rate') or '').replace('$', '').strip()) * 100))
            except ValueError:
                return jsonify({'error': 'The rate as dollars an hour, like 15.50.'}), 400
            if cents <= 0 or cents > PAY_MAX_CENTS:
                return jsonify({'error': 'The rate as dollars an hour, like 15.50.'}), 400
            effective = str(body.get('effective') or '').strip()
            if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', effective):
                return jsonify({'error': 'When does it start?'}), 400
            reason = str(body.get('reason') or '').strip()
            if reason not in PAY_REASONS:
                return jsonify({'error': 'Pick a reason.'}), 400
            note = str(body.get('note') or '').strip()[:200]
            if reason == 'Other' and not note:
                return jsonify({'error': 'Say what the change is for.'}), 400
            user = session.get('user') if isinstance(session.get('user'), dict) else {}
            rec = {'name': name, 'cents': cents, 'effective': effective, 'reason': reason,
                   'by': str(user.get('name') or 'Director').strip()[:80], 'at': int(time.time())}
            if note:
                rec['note'] = note
            rec.update(_pay_line(body.get('line'), body.get('step'), db.reference(PAY_SCALE_PATH).get()))
            rec.update(_pay_passed(name, reason, effective, body.get('passed')))
            db.reference(base).update({f'{int(time.time() * 1000):x}{secrets.token_hex(3)}': rec})
            print('[PAY] entry saved')
    entries = _pay_entries(name)
    try:
        entries = _pay_cleared(entries, forms_api.cleared_reviews())
    except Exception as e:
        print(f'[PAY] reviews not read: {type(e).__name__}')
    now, ahead = _pay_current(entries, _turnover_today())
    out = {'today': _turnover_today(), 'entries': entries, 'current': now, 'next': ahead, 'reasons': list(PAY_REASONS)}
    try:
        out['scale'] = _pay_against_scale(only=name)
    except Exception as e:             # the rate on file still shows
        print(f'[PAY] scale not read: {type(e).__name__}')
    resp = jsonify(out)
    resp.headers['Cache-Control'] = 'no-store'
    return resp


# ===== THE PAY SCALE (Tim, Dec 23 2026: "automatically input instead of
# manually inputting all those"; he picked "Fill everyone once, then
# suggest") =====
# The rules are pay_scale.py's, the page Admin -> Pay Scale
# (static/js/pay-scale.js). The same people as a pay rate (_pay_access), and
# nothing is written until a director saves the list they checked.
import pay_scale


PAY_CERT_DAYS = 120      # how long a passed certification stays on the page's own list


def _pay_line(line, step, kept):
    """What an entry keeps of the scale: the line, the step and the scale's
    figure that day, so a later level or scale change can be told."""
    rate = (((kept or {}).get('rates') or {}).get(line) or {}).get(step) if line in pay_scale.LINE_IDS and step in pay_scale.STEPS else None
    return {'line': line, 'step': step, 'scale': rate} if rate else {}


def _pay_review(name, reviews=None):
    """Their latest passed Certification Review, or None."""
    key = _turnover_key(name)
    return next((r for r in (forms_api.cleared_reviews() if reviews is None else reviews) if _turnover_key(r['name']) == key), None)


def _pay_passed(name, reason, effective, typed=''):
    """What a Certified entry keeps of the day they passed: the review's id
    (the day itself stays on the review, forms_api.cleared_on), or the day a
    director types when they passed outside the hub."""
    if reason != 'Certified':
        return {}
    review = _pay_review(name)
    if review and effective >= review['clearedOn']:
        return {'review': review['id']}
    typed = str(typed or '').strip()
    return {'passed': typed} if re.fullmatch(r'\d{4}-\d{2}-\d{2}', typed) else {}


def _pay_cleared(entries, reviews):
    """Each entry with `cleared`, the day they passed, read from its review."""
    days = {r['id']: r['clearedOn'] for r in reviews}
    return [dict(e, cleared=days.get(e.get('review')) or e.get('passed') or '') for e in entries]


def _pay_against_scale(only=None):
    """{rates, by, at, people, offScale}: everyone on the team (or `only` one
    person) against the scale."""
    import team_extras as te
    paths = (PAY_SCALE_PATH, te.LEVELS_PATH, f'{PAY_PATH}/{_profile_key(only)}' if only else PAY_PATH)
    kept, levels, pay = _firebase_get_all(*paths)
    kept, levels = kept if isinstance(kept, dict) else {}, levels if isinstance(levels, dict) else {}
    pay = {_profile_key(only): pay} if only else (pay if isinstance(pay, dict) else {})
    rates = kept.get('rates') or None
    profiles = _profiles_all()
    _, rosters, _ = _trainee_hours_live() if _ensure_cache() else (None, {}, None)
    gone = {_turnover_key(n) for n in _left_team(profiles, rosters, _turnover_today())}
    certs = {_profile_key(c['name']): c['level'] for c in forms_api.certs_waiting('director') or []}
    reviews, today = forms_api.cleared_reviews(), _turnover_today()
    periods = kept.get('periods') if isinstance(kept.get('periods'), dict) else dict(pay_scale.PAY_PERIODS)
    people, off, done = [], [], set()
    for p in _pass_people():
        key = _profile_key(p['name'])
        if key in done or (only and key != _profile_key(only)) or _turnover_key(p['name']) in gone:
            continue
        done.add(key)
        rec = levels.get(key) if isinstance(levels.get(key), dict) else {}
        level, passed = te.level_of(rec, p.get('role')), certs.get(key)
        # The pay step comes before the approval that sets the level: a passed review counts already.
        cert = bool(passed in te.LEVEL_IDS and level in te.LEVEL_IDS and te.LEVEL_IDS.index(passed) > te.LEVEL_IDS.index(level))
        level = passed if cert else level
        prof = profiles.get(key) if isinstance(profiles.get(key), dict) else {}
        seen = pay_scale.on_rosters(p['name'], prof.get('scheduleName'), rosters)
        got = pay_scale.person(p['name'], level, _pay_sorted(pay.get(key)), seen, rates, level_at=rec.get('at') or 0, cert=cert)
        if got:
            review = _pay_review(p['name'], reviews) if got['reason'] == 'Certified' else None
            cleared = (review or {}).get('clearedOn') or ''
            people.append(dict(got, levelLabel=te.LEVEL_LABEL.get(level, ''), cleared=cleared,
                               # Certified in the middle of a pay period, paid it from the next.
                               starts=pay_scale.next_period(periods, cleared or today)))
        else:
            off.append(p['name'])
    people.sort(key=lambda p: _turnover_key(p['name']))
    certified = []
    for r in reviews if not only else []:
        key = _profile_key(r['name'])
        if key not in done or r['clearedOn'] < (datetime.now(levelset_sync.STORE_TZ).date() - timedelta(days=PAY_CERT_DAYS)).isoformat():
            continue
        mine = [e for e in _pay_sorted(pay.get(key)) if e.get('reason') == 'Certified']
        e = next((e for e in mine if e.get('review') == r['id']), None) or next((e for e in mine if not e.get('review') and str(e.get('effective') or '') >= r['clearedOn']), None)
        certified.append({'name': r['name'], 'levelLabel': te.LEVEL_LABEL.get(r['level'], ''), 'cleared': r['clearedOn'], 'effective': (e or {}).get('effective') or ''})
    return {'periods': periods, 'certified': certified, 'rates': rates, 'by': kept.get('by') or '', 'at': kept.get('at') or 0, 'people': people,
            'offScale': sorted(off, key=_turnover_key), 'lines': [{'id': k, 'label': v} for k, v in pay_scale.LINES]}


def _pay_fill(body, by):
    """Save the checked list in one write. Someone whose rate changed since the
    page was read is left alone and named."""
    effective = str(body.get('effective') or '').strip()
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', effective):
        raise ValueError('When do the rates start?')
    rows = [r for r in body['fill'] if isinstance(r, dict)][:400] if isinstance(body.get('fill'), list) else []
    if not rows:
        raise ValueError('Nobody is ticked.')
    now = _pay_against_scale()
    if not now['rates']:
        raise ValueError('Put the pay scale in first.')
    here = {_turnover_key(p['name']): p for p in now['people']}
    changes, skipped, at = {}, [], int(time.time())
    for r in rows:
        p = here.get(_turnover_key(r.get('name')))
        if not p:
            raise ValueError(f'{str(r.get("name") or "Someone")[:80]} isn\u2019t on the team list.')
        line = str(r.get('line') or '')
        if line not in pay_scale.LINE_IDS or pay_scale.split_line(line)['kind'] != p['kind']:
            raise ValueError(f'{p["name"]}: pick Front or Kitchen, and open or limited.')
        cents = pay_scale.cents(r.get('rate'), PAY_MAX_CENTS)
        if cents is None:
            raise ValueError(f'{p["name"]}: the rate as dollars an hour, like 15.50.')
        starts = str(r.get('effective') or effective).strip()       # a certified person's own date
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', starts):
            raise ValueError(f'{p["name"]}: when does the new rate start?')
        if p['last'] != str(r.get('last') or ''):
            skipped.append(p['name'])
            continue
        changes[f'{_profile_key(p["name"])}/{int(time.time() * 1000):x}{secrets.token_hex(3)}'] = dict(
            {'name': p['name'], 'cents': cents, 'effective': starts, 'reason': p['reason'], 'by': by, 'at': at},
            **_pay_line(line, p['step'], now), **_pay_passed(p['name'], p['reason'], starts))
    if changes:
        db.reference(PAY_PATH).update(changes)     # one write: all of them or none
    print(f'[PAY] filled from the scale: {len(changes)}')
    return {'saved': len(changes), 'skipped': skipped}


@app.route('/api/team/pay-scale', methods=['GET', 'POST'])
def team_pay_scale():
    """GET: the scale and everyone against it. POST {rates: {line: {start,
    cert}}} keeps a scale; POST {periods: {start, days}} when pay periods
    start; POST {fill: [{name, line, rate, last, effective}], effective} saves
    the list."""
    if not _pay_access():
        return jsonify({'error': 'Directors only.'}), 403
    did = {}
    if request.method == 'POST':
        body = request.get_json(silent=True) or {}
        user = session.get('user') if isinstance(session.get('user'), dict) else {}
        by = str(user.get('name') or 'Director').strip()[:80]
        try:
            if 'fill' in body:
                did = _pay_fill(body, by)
            elif 'periods' in body:
                db.reference(PAY_SCALE_PATH).update({'periods': pay_scale.clean_periods(body['periods'])})
                print('[PAY] pay periods saved')
            else:
                rates = pay_scale.clean_scale(body.get('rates'), PAY_MAX_CENTS)
                db.reference(PAY_SCALE_PATH).update({'rates': rates, 'by': by, 'at': int(time.time())})
                print('[PAY] scale saved')
        except ValueError as e:
            return jsonify({'error': str(e)}), 400
    resp = jsonify(dict(_pay_against_scale(), today=_turnover_today(), **did))
    resp.headers['Cache-Control'] = 'no-store'
    return resp


@app.route('/api/team/headcount', methods=['GET'])
def team_headcount():
    if not _turnover_access():
        return jsonify({'error': 'Directors and the admin team only.'}), 403
    resp = jsonify(_turnover_out())
    resp.headers['Cache-Control'] = 'no-store'
    return resp


@app.route('/api/team/names', methods=['GET'])
def team_names():
    """The PIN list's names and roles, never a PIN: who Set Ups picks from
    when a leader adds someone to a day by hand (Tim, Oct 25 2026: typed
    names turned up on Our Team as people with no PIN). Anyone signed in on
    this device, a person or a shared device; nobody signed in gets nothing,
    and the page falls back on the names on the schedule."""
    if not (session.get('manager') or _who_name()):
        return jsonify({'names': []})
    try:
        turnover = db.reference(TURNOVER_PATH).get() or {}
        _departures_sweep(turnover)        # a last day passed: their PIN comes off first
    except Exception as e:
        print(f'[TEAM] departed not read: {type(e).__name__}')
        turnover = None
    pins = _auth_lists().get('pins') or {}
    outside = _outside_keys()
    seen, out = set(), []
    for rec in pins.values():
        name = str((rec or {}).get('name') or '').strip() if isinstance(rec, dict) else ''
        if name and _turnover_key(name) in outside:
            continue
        if name and name.lower() not in seen:
            seen.add(name.lower())
            out.append({'name': name, 'role': _team_role(rec) or ''})
    out.sort(key=lambda r: r['name'].lower())
    left = sorted(_departed(turnover, pins).values(), key=lambda d: d['name']) if turnover is not None else []
    resp = jsonify({'names': out, 'departed': left})
    resp.headers['Cache-Control'] = 'no-store'
    return resp


@app.route('/api/team/outside', methods=['POST'])
def team_outside():
    """Mark someone on the PIN list Not in restaurant, or back ({name, on}):
    on payroll but never in the restaurant (Tim, Dec 18 2026). They keep
    their PIN and sign-in; every team list and count leaves them out.
    Directors, the manager PIN and the Admin Team (who keep the team list)."""
    if not session.get('manager'):
        return jsonify({'error': 'Directors only.'}), 403
    body = request.get_json(silent=True) or {}
    name = re.sub(r'\s+', ' ', str(body.get('name') or '')).strip()[:80]
    pins = db.reference(TEAM_PINS_PATH).get() or {}
    listed = next((v.get('name') for v in pins.values() if isinstance(v, dict) and _turnover_key(v.get('name')) == _turnover_key(name)), '')
    if not listed:
        return jsonify({'error': 'That name isn’t on the PIN list. Reload and try again.'}), 404
    ref = db.reference(f'{OUTSIDE_PATH}/{_profile_key(listed)}')
    if body.get('on'):
        by = str((session.get('user') or {}).get('name') or 'Director').strip()[:80]
        ref.set({'name': listed, 'by': by, 'at': int(time.time())})
    else:
        ref.delete()
    print(f"[TEAM] not in restaurant: {'on' if body.get('on') else 'off'}")
    _auth_changed()
    resp = jsonify(dict(_turnover_out(), success=True))
    resp.headers['Cache-Control'] = 'no-store'
    return resp


@app.route('/api/team/role', methods=['POST'])
def team_role():
    """Set someone's role on the clock-in PIN list ({name, role}) from the
    team list in Manage → Directors (Tim, Oct 23 2026: one list, each person
    with their role). Directors and the manager PIN only. A team role only:
    a clock-in PIN never opens Manage. The PIN stays as it is."""
    if not session.get('manager'):
        return jsonify({'error': 'Directors only.'}), 403
    body = request.get_json(silent=True) or {}
    name = re.sub(r'\s+', ' ', str(body.get('name') or '')).strip()
    role = str(body.get('role') or '')
    if not name:
        return jsonify({'error': 'Whose role?'}), 400
    if role not in TEAM_ROLES:
        return jsonify({'error': 'Pick Team Member, Trainer, Team Lead or Admin Team.'}), 400
    pins = db.reference(TEAM_PINS_PATH).get() or {}
    keys = [k for k, v in pins.items() if isinstance(v, dict) and _turnover_key(v.get('name')) == _turnover_key(name)]
    if not keys:
        return jsonify({'error': 'That name isn’t on the PIN list. Reload and try again.'}), 404
    for k in keys:
        db.reference(f'{TEAM_PINS_PATH}/{k}').set(dict(pins[k], role=role))
    print(f"[TEAM] role set: {ROLE_LABELS[role]}")
    _auth_changed()
    resp = jsonify(dict(_turnover_out(), success=True))
    resp.headers['Cache-Control'] = 'no-store'
    return resp


def _put_team_pin(name, pin, role):
    """Put one person's PIN on the list (an HMAC, never the PIN), replacing
    any PIN that name had. Returns (the keys they had before, error)."""
    salt = _team_pin_salt(create=True)
    key = _team_pin_key(pin, salt)
    with _turnover_lock:
        before = dict(db.reference(TEAM_PINS_PATH).get() or {})
        theirs = [k for k, v in before.items() if isinstance(v, dict) and _turnover_key(v.get('name')) == _turnover_key(name)]
        holder = before.get(key)
        if (isinstance(holder, dict) and _turnover_key(holder.get('name')) != _turnover_key(name)) or (key not in before and _manage_pin_checker()(pin)):
            return theirs, 'That PIN can’t be used. Pick another.'
        if not role:
            role = next((before[k].get('role') for k in theirs if before[k].get('role') in TEAM_ROLES), 'member')
        rec = {'name': name, 'role': role, 'addedAt': int(time.time())}
        db.reference(f'{TEAM_PINS_PATH}/{key}').set(rec)
        for k in theirs:
            if k != key:
                db.reference(f'{TEAM_PINS_PATH}/{k}').delete()
    after = {k: v for k, v in before.items() if k not in theirs}
    after[key] = rec
    if not theirs:
        _turnover_after_pins(before, after, source='pin-added')
    _auth_changed()
    return theirs, ''


@app.route('/api/team/pin', methods=['POST'])
def team_pin():
    """Put someone's clock-in PIN on file ({name, pin, role?}) from Our Team
    (Tim, Oct 25 2026): directors and the admin team, for someone on the
    schedule with no PIN on file, or to change a PIN. It goes on the list as
    an HMAC like every other, replaces any PIN that person had, and is never
    sent back: nobody can view a PIN. A PIN someone else has (or the manager
    or director PIN) is refused without saying whose it is."""
    if not _turnover_access():
        return jsonify({'error': 'Directors and the admin team only.'}), 403
    body = request.get_json(silent=True) or {}
    name = re.sub(r'\s+', ' ', str(body.get('name') or '')).strip()[:80]
    pin = str(body.get('pin') or '').strip()
    role = str(body.get('role') or '').strip().lower()
    if not name:
        return jsonify({'error': 'Whose PIN?'}), 400
    if not TEAM_PIN_RE.match(pin):
        return jsonify({'error': 'A clock-in PIN is 6 digits.'}), 400
    if role and role not in TEAM_ROLES:
        return jsonify({'error': 'Pick Team Member, Trainer, Team Lead or Admin Team.'}), 400
    theirs, err = _put_team_pin(name, pin, role)
    if err:
        return jsonify({'error': err}), 400
    print('[TEAM] PIN put on file' + (' (changed)' if theirs else ''))
    resp = jsonify(dict(_turnover_out(), success=True))
    resp.headers['Cache-Control'] = 'no-store'
    return resp


# ===== ADD A TEAM MEMBER =====
# Tim, Dec 9 2026: "Is there an easy way to add individual team members when
# they're hired for easy onboarding? Or do i have to just upload a new pin
# list". One person, the day they're hired: their name, clock-in PIN, role,
# hire date and birthday, in one step (Profiles → Team, or Manage → Team and
# sign-in). The PIN goes on the list the way Set PIN puts one there, so they
# sign in at once and the next PIN report matches them by PIN (the same PIN
# is the same person); the dates go on their profile, so New Hires, Tenure
# and Celebrate count them from today. Directors, the manager PIN and the
# Admin Team, as Set PIN is (`_turnover_access`).
TEAM_ADD_AHEAD_DAYS = 60     # a hire date can be a start date up to this far ahead

@app.route('/api/team/add', methods=['POST'])
def team_add():
    if not _turnover_access():
        return jsonify({'error': 'Directors and the admin team only.'}), 403
    body = request.get_json(silent=True) or {}
    name = re.sub(r'\s+', ' ', str(body.get('name') or '')).strip()[:80]
    pin = str(body.get('pin') or '').strip()
    role = str(body.get('role') or 'member').strip().lower()
    hire = str(body.get('hireDate') or '').strip()
    bday = str(body.get('birthday') or '').strip()
    today = _turnover_today()
    if len(name.split(' ')) < 2:
        return jsonify({'error': 'Their first and last name, the way the schedule spells it.'}), 400
    # A director (Tim, Dec 11 2026: "remove the add a director function,
    # let's just have add team member"): their own clock-in PIN is optional
    # (they can sign in with Google or the director PIN). It goes on the PIN
    # list as a Team Member's, the way the PIN report keeps one; the page
    # puts their name on the Directors list, which makes it sign in as a
    # director (`_pin_role`).
    director = role == 'director'
    if not (TEAM_PIN_RE.match(pin) or (director and not pin)):
        return jsonify({'error': 'A clock-in PIN is 6 digits.'}), 400
    if role not in TEAM_ROLES and not director:
        return jsonify({'error': 'Pick Team Member, Trainer, Team Lead, Admin Team or Director.'}), 400
    for v in (hire, bday):
        if v and not re.fullmatch(r'\d{4}-\d{2}-\d{2}', v):
            return jsonify({'error': 'Dates as year-month-day.'}), 400
    try:
        ahead = (datetime.fromisoformat(hire).date() - datetime.fromisoformat(today).date()).days if hire else 0
    except ValueError:
        return jsonify({'error': 'That hire date isn’t a day.'}), 400
    if ahead > TEAM_ADD_AHEAD_DAYS:
        return jsonify({'error': 'That hire date is more than two months away.'}), 400
    if bday and bday >= today:
        return jsonify({'error': 'That birthday is in the future.'}), 400
    pins = db.reference(TEAM_PINS_PATH).get() or {}
    if any(isinstance(v, dict) and _turnover_key(v.get('name')) == _turnover_key(name) for v in pins.values()):
        return jsonify({'error': f'{name} is already on the team. Open their profile to change their PIN or role.'}), 400
    if pin:
        _, err = _put_team_pin(name, pin, 'member' if director else role)
        if err:
            return jsonify({'error': err}), 400
    # Their profile: what was typed over anything already kept for the name
    # (a profile saved before they had a PIN keeps its permit and notes).
    ref = db.reference(f'{PROFILES_PATH}/{_profile_key(name)}')
    had = ref.get()
    rec = dict(had) if isinstance(had, dict) else {}
    rec['name'] = name
    rec['hireDate'] = hire or today
    if bday:
        rec['birthday'] = bday
    rec['by'] = str((session.get('user') or {}).get('name') or ('Director' if session.get('manager') else '')).strip()[:80]
    rec['at'] = int(time.time())
    # In training (Tim, Dec 17 2026: one mark): on by default for a Team
    # Member, the form's switch otherwise. Set up here, so the PIN report's
    # list never asks about them again.
    training = body.get('training')
    rec['training'] = (role in onboarding.DEFAULT_TRAINING) if training is None else bool(training) and not director
    rec.pop('trainingDone', None)
    rec['onboarded'] = {'by': rec['by'], 'at': rec['at']}
    ref.set(rec)
    _profiles_changed()
    print(f"[TEAM] added: {'Director' if director else ROLE_LABELS[role]}")
    resp = jsonify(dict(_turnover_out(), success=True, added=name))
    resp.headers['Cache-Control'] = 'no-store'
    return resp


@app.route('/api/team/departures', methods=['POST', 'DELETE'])
def team_departures():
    """Log or update a departure ({id?, name, lastDay, type, reason, rehire}),
    dismiss a false alarm ({id, status: 'dismissed'}), or remove one logged
    by mistake (DELETE {id})."""
    if not _turnover_access():
        return jsonify({'error': 'Directors and the admin team only.'}), 403
    body = request.get_json(silent=True) or {}
    did = str(body.get('id') or '')
    if did and not re.fullmatch(r'[0-9a-f]{8,16}', did):
        return jsonify({'error': 'Unknown departure.'}), 400
    by = str((session.get('user') or {}).get('name') or ('Director' if session.get('manager') else '')).strip()[:80]
    with _turnover_lock:
        ref = db.reference(TURNOVER_PATH)
        data = ref.get() or {}
        departures = data.get('departures') or {}
        if did and did not in departures:
            return jsonify({'error': 'That departure isn’t there any more. Reload.'}), 404
        pins_changed = False
        if request.method == 'DELETE':
            if not did:
                return jsonify({'error': 'Which departure?'}), 400
            gone = departures.pop(did)
            # Logged by mistake: the PIN it took off the list goes back.
            stash = gone.get('pin') if isinstance(gone.get('pin'), dict) else {}
            if stash:
                current = db.reference(TEAM_PINS_PATH).get() or {}
                for k, v in stash.items():
                    if k not in current and isinstance(v, dict):
                        db.reference(f'{TEAM_PINS_PATH}/{k}').set(v)
                        pins_changed = True
        elif body.get('status') == 'dismissed':
            if not did:
                return jsonify({'error': 'Which departure?'}), 400
            departures[did] = dict(departures[did], status='dismissed', by=by, at=int(time.time()))
        else:
            name = re.sub(r'\s+', ' ', str(body.get('name') or '')).strip()[:80]
            last_day = str(body.get('lastDay') or '')
            kind = body.get('type')
            rehire = body.get('rehire') or 'unsure'
            if not name:
                return jsonify({'error': 'Who left?'}), 400
            if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', last_day):
                return jsonify({'error': 'Pick their last day.'}), 400
            if kind not in DEPARTURE_TYPES:
                return jsonify({'error': 'Pick quit, let go or another reason.'}), 400
            if rehire not in REHIRE_CHOICES:
                return jsonify({'error': 'Eligible for rehire: yes, no or not sure.'}), 400
            old = departures.get(did) or {}
            # Whoever left comes off the clock-in PIN list, so they can't sign
            # in and the hub stops offering them (Tim, Oct 25 2026). Their role
            # is the list's, not the page's.
            pins = db.reference(TEAM_PINS_PATH).get() or {}
            theirs = _pins_of(pins, name)          # under any spelling (Tim, Oct 30 2026)
            listed_role = next((v.get('role') for v in theirs.values() if v.get('role')), '')
            rec = {'name': name, 'role': str(listed_role or body.get('role') or old.get('role') or '')[:20], 'lastDay': last_day, 'type': kind,
                   'reason': str(body.get('reason') or '').strip()[:600], 'rehire': rehire, 'status': 'logged',
                   'source': old.get('source') or 'manual', 'noticed': old.get('noticed') or _turnover_today(),
                   'by': by, 'at': int(time.time())}
            stash = dict(old.get('pin') or {}) if isinstance(old.get('pin'), dict) else {}
            if last_day >= _turnover_today():
                # Gave notice (Tim, Oct 26 2026): on the team, and signing in,
                # through their last day; _departures_sweep takes the PIN off
                # the day after. A last day moved later puts a PIN back.
                rec['notice'] = True
                for k, v in stash.items():
                    if k not in pins and isinstance(v, dict):
                        db.reference(f'{TEAM_PINS_PATH}/{k}').set(v)
                        pins_changed = True
                stash = {}
            else:
                for k, v in theirs.items():
                    db.reference(f'{TEAM_PINS_PATH}/{k}').delete()
                    stash[k] = v
                    pins_changed = True
            if stash:
                rec['pin'] = stash
            departures[did or secrets.token_hex(6)] = rec
        data['departures'] = departures
        ref.set(data)
        _turnover_changed()
    if pins_changed:
        _auth_changed()                    # their sign-ins end now
    resp = jsonify(dict(_turnover_out(), success=True))
    resp.headers['Cache-Control'] = 'no-store'
    return resp

@app.route('/api/accounts/pins/read', methods=['POST'])
def accounts_pins_read():
    """The store's PIN report as a PDF (Tim, Oct 19 2026): read it into rows
    of name, PIN and role and hand them back to the owner's page to check
    and save (/api/accounts/pins). Nothing from the file is kept or logged."""
    gate = _owner_only()
    if gate:
        return gate
    f = request.files.get('file')
    if not f:
        return jsonify({'error': 'Pick the PIN report first.'}), 400
    data = f.read(PIN_REPORT_MAX_BYTES + 1)
    if len(data) > PIN_REPORT_MAX_BYTES:
        return jsonify({'error': 'That file is over 5 MB.'}), 413
    try:
        out = read_pin_report(data)
    except PinReportError as e:
        return jsonify({'error': str(e)}), 400
    resp = jsonify(out)
    resp.headers['Cache-Control'] = 'no-store'
    return resp

@app.route('/api/reports/analytics-pdf', methods=['POST'])
def reports_analytics_pdf():
    """An Analytics Hub dashboard PDF from the Schedule Builder's bundle
    (Daily Detail and Sales Data, Tim, Oct 20 2026; Productivity, Labor Cost
    and Sales Curve, Oct 22): read into rows for the page to file
    (analytics_pdf.py). Managers only; nothing from the file is kept."""
    if not session.get('manager'):
        return jsonify({'error': 'Manager sign-in required'}), 403
    f = request.files.get('file')
    if not f:
        return jsonify({'error': 'Pick the PDF first.'}), 400
    data = f.read(PIN_REPORT_MAX_BYTES + 1)
    if len(data) > PIN_REPORT_MAX_BYTES:
        return jsonify({'error': 'That file is over 5 MB.'}), 413
    try:
        out = read_analytics_pdf(data)
    except AnalyticsPdfError as e:
        return jsonify({'error': str(e), 'notAnalytics': True}), 400
    resp = jsonify(out)
    resp.headers['Cache-Control'] = 'no-store'
    return resp

@app.route('/api/manager/set-pin', methods=['POST'])
def manager_set_pin():
    if not session.get('manager'):
        return jsonify({'error': 'Not authorized'}), 403

    data = request.json or {}
    new_pin = data.get('pin', '')
    if not new_pin or len(new_pin) < 4:
        return jsonify({'error': 'PIN must be at least 4 characters'}), 400

    if _tries_spent('set-pin'):
        return jsonify({'error': 'Too many tries. Wait an hour, then try again.'}), 429
    if _pin_taken(DIRECTOR_PIN_PATH, new_pin):
        return jsonify({'error': 'That PIN can’t be used. Pick another.'}), 400
    if _team_pin_lookup(new_pin):
        return jsonify({'error': 'That’s someone’s own clock-in PIN. Pick another.'}), 400

    new_hash = generate_password_hash(new_pin)
    db.reference('secure/managerPinHash').set(new_hash)
    _remember_manage_pin('manager', new_hash, new_pin)
    return jsonify({'success': True})

# ===== UNIFORM PICTURES =====
# A picture per uniform item (Tim, Oct 16 2026), so the team member sees
# what they're ordering. Managers upload them in Manage → Uniforms; the page
# shrinks each one first (a JPEG about 640px wide). They're kept apart from
# the app state ('uniformImages/<item id>': {type, data (base64), v}) so the
# 30-second sync never carries them, and served with long caching: the
# catalog item holds the version, so a new picture is a new URL.
UNIFORM_IMAGES_PATH = 'uniformImages'
UNIFORM_IMAGE_MAX_BYTES = 400 * 1024
UNIFORM_IMAGE_TYPES = {'image/jpeg', 'image/png', 'image/webp'}
_UNIFORM_ID = re.compile(r'^[A-Za-z0-9_-]{1,64}$')
_uniform_image_cache = {}   # {item id: (v, type, bytes)}: a picture read once per server start

def _uniform_image_signature(raw):
    if raw.startswith(b'\xff\xd8\xff'):
        return 'image/jpeg'
    if raw.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'image/png'
    if raw[:4] == b'RIFF' and raw[8:12] == b'WEBP':
        return 'image/webp'
    return None

UNIFORM_BUNDLED_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'static', 'uniforms')

@app.route('/api/uniform-image/<item_id>', methods=['GET'])
def uniform_image_get(item_id):
    if not _UNIFORM_ID.match(item_id):
        return jsonify({'error': 'Not found'}), 404
    cached = _uniform_image_cache.get(item_id)
    if not cached:
        rec = db.reference(f'{UNIFORM_IMAGES_PATH}/{item_id}').get()
        if not isinstance(rec, dict) or not rec.get('data'):
            # A picture that came with the item (static/uniforms; the men's
            # outerwear, Oct 23 2026), until a manager uploads another.
            bundled = os.path.join(UNIFORM_BUNDLED_DIR, f'{item_id}.jpg')
            if not os.path.isfile(bundled):
                return jsonify({'error': 'Not found'}), 404
            with open(bundled, 'rb') as f:
                raw = f.read()
            rec = {'v': 'bundled'}
        else:
            try:
                raw = base64.b64decode(rec['data'], validate=True)
            except (ValueError, TypeError):
                return jsonify({'error': 'Not found'}), 404
        cached = (str(rec.get('v') or ''), _uniform_image_signature(raw) or 'image/jpeg', raw)
        _uniform_image_cache[item_id] = cached
    v, ctype, raw = cached
    etag = f'"{v}"'
    if v and request.headers.get('If-None-Match') == etag:
        return Response(status=304)
    res = Response(raw, mimetype=ctype)
    # The URL carries the version, so a picture never changes under it.
    res.headers['Cache-Control'] = 'public, max-age=31536000, immutable' if request.args.get('v') == v and v else 'no-cache'
    res.headers['ETag'] = etag
    res.headers['X-Content-Type-Options'] = 'nosniff'
    return res

@app.route('/api/uniform-image/<item_id>', methods=['POST', 'DELETE'])
def uniform_image_set(item_id):
    if not session.get('manager'):
        return jsonify({'error': 'Manager sign-in required'}), 403
    if not _UNIFORM_ID.match(item_id):
        return jsonify({'error': 'Bad item'}), 400
    ref = db.reference(f'{UNIFORM_IMAGES_PATH}/{item_id}')
    if request.method == 'DELETE':
        ref.delete()
        _uniform_image_cache.pop(item_id, None)
        return jsonify({'success': True})
    if request.content_length and request.content_length > UNIFORM_IMAGE_MAX_BYTES * 2:
        return jsonify({'error': 'That picture is too big.'}), 413
    data = (request.get_json(silent=True) or {}).get('data')
    m = re.match(r'^data:(image/[a-z]+);base64,([A-Za-z0-9+/=]+)$', data or '')
    if not m:
        return jsonify({'error': 'Send the picture as a JPEG, PNG or WebP.'}), 400
    try:
        raw = base64.b64decode(m.group(2), validate=True)
    except (ValueError, TypeError):
        return jsonify({'error': 'That picture couldn’t be read.'}), 400
    ctype = _uniform_image_signature(raw)
    if ctype not in UNIFORM_IMAGE_TYPES:
        return jsonify({'error': 'Send the picture as a JPEG, PNG or WebP.'}), 400
    if len(raw) > UNIFORM_IMAGE_MAX_BYTES:
        return jsonify({'error': 'That picture is too big.'}), 413
    v = hashlib.sha1(raw).hexdigest()[:12]
    ref.set({'type': ctype, 'data': base64.b64encode(raw).decode('ascii'), 'v': v, 'at': int(time.time())})
    _uniform_image_cache[item_id] = (v, ctype, raw)
    return jsonify({'success': True, 'v': v})

# ===== DIRECTOR PIN =====
# Directors sign in on the same PIN screen with their own PIN. The first one
# is set from any manager session (Tim sets it right after this ships); after
# that only a director session can change it. It can't match the manager PIN.
DIRECTOR_PIN_PATH = 'secure/directorPinHash'

def _pin_taken(path, pin):
    """True when `pin` is the PIN stored at `path`. Every check costs one of
    the few an hour allows, so this can't be used to find the other PIN."""
    _tried('set-pin')
    stored = db.reference(path).get()
    return bool(stored and check_password_hash(stored, pin))

@app.route('/api/director/set-pin', methods=['POST'])
def director_set_pin():
    if not session.get('manager'):
        return jsonify({'error': 'Not authorized'}), 403
    if _tries_spent('set-pin'):
        return jsonify({'error': 'Too many tries. Wait an hour, then try again.'}), 429
    if db.reference(DIRECTOR_PIN_PATH).get() and not session.get('director'):
        return jsonify({'error': 'Sign in with the director PIN to change it'}), 403

    data = request.json or {}
    new_pin = data.get('pin', '')
    if not isinstance(new_pin, str) or len(new_pin) < 4:
        return jsonify({'error': 'PIN must be at least 4 characters'}), 400
    if _pin_taken('secure/managerPinHash', new_pin):
        return jsonify({'error': 'The director PIN has to be different from the manager PIN.'}), 400
    # Nobody's own clock-in PIN (Tim, Nov 24 2026: his was the director PIN
    # too, so it signed him in as "Director", never by name).
    if _team_pin_lookup(new_pin):
        return jsonify({'error': 'That’s someone’s own clock-in PIN. Pick another.'}), 400

    new_hash = generate_password_hash(new_pin)
    db.reference(DIRECTOR_PIN_PATH).set(new_hash)
    _remember_manage_pin('director', new_hash, new_pin)
    session['director'] = True
    return jsonify({'success': True})

# ===== LEVELSET PEA RATINGS =====

@app.route('/api/pea/parse', methods=['POST'])
def pea_parse():
    """Reads a Levelset Positional Excellence Ratings PDF and returns the
    ratings. Nothing is stored here — the page merges them into app state."""
    if not session.get('manager'):
        return jsonify({'error': 'Manager sign-in required'}), 403
    upload = request.files.get('file')
    if not upload or not upload.filename:
        return jsonify({'error': 'No file uploaded'}), 400
    if not upload.filename.lower().endswith('.pdf'):
        return jsonify({'error': 'Upload the PDF export from Levelset'}), 400
    try:
        return jsonify(parse_pea_pdf(upload.stream))
    except PeaParseError as e:
        return jsonify({'error': str(e)}), 400
    except Exception as e:
        print(f"[PEA PARSE ERROR] {e}")
        return jsonify({'error': 'Could not read that PDF'}), 500

REPORT_MAX_BYTES = 40 * 1024 * 1024   # Smart Shop PDFs carry photos (10–20 MB each)

@app.route('/api/reports/parse', methods=['POST'])
def reports_parse():
    """Reads an Ops Hub Smart Shop or food safety PDF (or the zip Ops Hub
    downloads) and returns what's in it. Nothing is stored here. A PDF it
    doesn't recognize comes back as kind None (the page then tries PEA)."""
    if not session.get('manager'):
        return jsonify({'error': 'Manager sign-in required'}), 403
    if request.content_length and request.content_length > REPORT_MAX_BYTES:
        return jsonify({'error': 'That file is over 40 MB. Upload the reports one at a time.'}), 413
    upload = request.files.get('file')
    if not upload or not upload.filename:
        return jsonify({'error': 'No file uploaded'}), 400
    if not upload.filename.lower().endswith(('.pdf', '.zip')):
        return jsonify({'error': 'Upload the PDF (or the zip) from Ops Hub'}), 400
    try:
        return jsonify({'reports': parse_report_file(upload.read(), upload.filename)})
    except ReportParseError as e:
        return jsonify({'error': str(e)}), 400
    except Exception as e:
        print(f"[REPORT PARSE ERROR] {e}")
        return jsonify({'error': 'Could not read that file'}), 500

# One Levelset fetch a minute at most, however many times the button's pressed.
_levelset_last = {'at': 0.0, 'reply': None}
LEVELSET_MIN_GAP = 60

@app.route('/api/pea/levelset-sync', methods=['POST'])
def pea_levelset_sync():
    """PEA ratings pulled from Levelset's share link (see levelset_sync.py).
    Nothing is stored here — the page merges them like a PDF upload."""
    if not session.get('manager'):
        return jsonify({'error': 'Manager sign-in required'}), 403
    token = levelset_sync.configured_token()
    if not token:
        return jsonify({'error': 'not_configured',
                        'message': f'Set {levelset_sync.TOKEN_ENV} on the server to the Levelset share code.'}), 400
    now = time.time()
    if _levelset_last['reply'] and now - _levelset_last['at'] < LEVELSET_MIN_GAP:
        return jsonify(_levelset_last['reply'])
    try:
        reply = levelset_sync.fetch_ratings(token)
    except levelset_sync.LevelsetError as e:
        return jsonify({'error': str(e)}), 502
    except Exception as e:
        print(f"[LEVELSET SYNC ERROR] {type(e).__name__}")
        return jsonify({'error': 'Levelset sync failed'}), 500
    notes = reply.pop('notes', None) or []
    try:
        if notes:
            _save_levelset_notes(notes)
    except Exception as e:
        # The ratings still go to the page; the notes come again next sync.
        print(f"[LEVELSET NOTES ERROR] {type(e).__name__}")
    _levelset_last.update(at=now, reply=reply)
    seen = (reply.get('summary') or {}).get('notes') or {}
    print(f"[LEVELSET SYNC] {len(reply['ratings'])} ratings, {len(notes)} notes; "
          f"note-like fields {seen.get('noteLike', {})}; rating fields {seen.get('keys', [])}")
    return jsonify(reply)

# ===== PEA SCORES PAGE (pea_board.py; Tim, Dec 1 2026) =====
# The live PEA scoreboard for Team Leads and up: read from Levelset each time
# it's asked for, kept in memory a short while so a dozen phones opening it
# at once make one Levelset call. Nothing is saved. Team Leads and directors
# see every score, leaders' included (Tim, Dec 1 2026: "Everything Levelset
# shows"); no one gets raters or notes.
import pea_board
import pea_insights
import pea_notes as pea_feed   # "pea_notes" is the directors' notes route below
PEA_BOARD_FRESH = 90            # seconds an answer from Levelset is reused as it is
PEA_BOARD_STALE_OK = 6 * 3600   # an older answer is shown (and said so) if Levelset won't answer
PEA_BOARD_RETRY = 30            # seconds between tries after Levelset didn't answer
# Levelset's answer is kept in memory. Past PEA_BOARD_FRESH the last answer
# is sent at once and Levelset is asked again in the background (Tim, Dec 15
# 2026, a video of pages slow "each and every open": Home's lines, Scoreboards,
# PEAs, Leaderboards and New Hires each waited on Levelset, two calls in a row,
# whenever the answer was over 90 seconds old, and every other request that
# needed it queued behind them). Only a server with no answer, or one older
# than PEA_BOARD_STALE_OK, waits for Levelset.
_pea_board_cache = {'at': 0.0, 'ratings': None, 'notes': [], 'error': None, 'tried': 0.0, 'refreshing': False}
_pea_board_lock = threading.Lock()        # the cache
_pea_board_fetching = threading.Lock()    # one Levelset read at a time

def _pea_board_in_background(fn):
    threading.Thread(target=fn, name='pea-board-refresh', daemon=True).start()

def _pea_board_fetch(token, since=None):
    """Read Levelset now and keep the answer; the error's words, or None.
    With `since`, an answer kept after it (another request read Levelset
    while this one waited its turn) is enough."""
    with _pea_board_fetching:
        if since is not None:
            with _pea_board_lock:
                if _pea_board_cache['ratings'] is not None and _pea_board_cache['at'] > since:
                    return None
        try:
            ratings, notes = [], []
            for area in levelset_sync.AREAS:
                people = levelset_sync.fetch_area(token, area)
                found, _ = levelset_sync.normalize(people)
                ratings += [dict(r, area=area) for r in found]
                notes += levelset_sync.notes_of(people)    # kept in memory for My PEAs' notes, never sent with the board
        except Exception as e:
            err = str(e) if isinstance(e, levelset_sync.LevelsetError) else f'Levelset not read ({type(e).__name__}).'
            print(f"[PEA BOARD] Levelset: {err}")
            with _pea_board_lock:
                _pea_board_cache.update(error=err, tried=time.time(), refreshing=False)
            return err
        with _pea_board_lock:
            _pea_board_cache.update(at=time.time(), ratings=ratings, notes=notes, error=None, tried=time.time(), refreshing=False)
        return None

def _pea_board_ratings(token, now=None):
    """(ratings, fetched_at, error): Levelset's last 90 days, both sides.
    `error` says the answer is older than it should be because Levelset
    didn't answer the last time it was asked."""
    now = now or time.time()
    with _pea_board_lock:
        c = _pea_board_cache
        held = c['ratings'] is not None and now - c['at'] < PEA_BOARD_STALE_OK
        if held and now - c['at'] < PEA_BOARD_FRESH:
            return c['ratings'], c['at'], None
        refresh = held and not c['refreshing'] and now - c['tried'] >= PEA_BOARD_RETRY
        if refresh:
            c['refreshing'] = True
    if held:
        if refresh:
            try:
                _pea_board_in_background(lambda: _pea_board_fetch(token))
            except Exception as e:      # no thread to be had: the answer held still stands
                print(f'[PEA BOARD] refresh not started: {type(e).__name__}')
                with _pea_board_lock:
                    _pea_board_cache['refreshing'] = False
        with _pea_board_lock:
            return c['ratings'], c['at'], c['error']
    # Nothing to show yet (a fresh start) or too old to show: wait for Levelset.
    err = _pea_board_fetch(token, since=c['at'])
    with _pea_board_lock:
        if c['ratings'] is not None and time.time() - c['at'] < PEA_BOARD_STALE_OK:
            return c['ratings'], c['at'], err
    return None, 0, err

def _pea_on_team(ratings, aliases):
    """The Levelset names (rated or rating) that are someone on Profiles' list
    today (Tim, Dec 7 2026: list "active team members" only; pea_mine.on_team).
    None, and nobody hidden, when the list can't be read."""
    try:
        if not (_auth_lists().get('pins') or {}):
            return None                      # no PIN list read: the Directors alone would hide the team
        team = [p['name'] for p in _pass_people()]
    except Exception as e:
        print(f'[PEA BOARD] team list not read: {type(e).__name__}')
        return None
    names = set()
    for r in ratings or ():
        if isinstance(r, dict):
            names.update(n for n in (r.get('employee'), r.get('leader')) if isinstance(n, str) and n)
    return pea_mine.on_team(names, team, aliases)

@app.route('/api/pea/board')
def pea_board_get():
    if not _signed_in_by_name():
        return jsonify({'error': 'Sign in with your clock-in PIN to see the PEA scores.'}), 403
    if not _trainer_or_up():
        return jsonify({'error': 'The store’s PEAs are for Trainers and up.'}), 403
    token = levelset_sync.configured_token()
    if not token:
        return jsonify({'error': 'not_configured', 'message': 'Levelset isn’t connected to the hub yet.'}), 503
    ratings, at, error = _pea_board_ratings(token)
    if ratings is None:
        return jsonify({'error': 'levelset', 'message': 'Levelset didn’t answer. Try again in a minute.'}), 502
    today = datetime.now(levelset_sync.STORE_TZ).date()
    out = pea_board.board(ratings, full=True, today=today)   # every score, leaders' too (Tim, Dec 1 2026)
    out.update(fetchedAt=int(at * 1000), stale=bool(error), windowDays=levelset_sync.WINDOW_DAYS)
    # Levelset's own board, raters and notes included, for everyone who can open
    # the page (Tim, Dec 2 2026: "accessible by all team members"; "Thats fine"
    # to raters and notes). Only from here, so the share code is never in the
    # page's source for a signed-out device.
    out['levelsetUrl'] = f'https://app.levelset.io/public/positional-excellence/{token}'
    # Insights in place of the hub's own board (Tim, Dec 4 2026): the story the
    # ratings tell. Names only for Team Leads and up, raters' calibration for
    # directors (pea_insights). Labels are the saved section's, already cached.
    level = 'director' if session.get('manager') else 'lead' if _lead_or_up() else 'team'
    try:
        pea = (_read_sections() or {}).get('pea') or {}
        labels = (pea.get('peaRatings') or {}).get('labels') or {}
        aliases = pea.get('peaNameAliases') or {}
    except Exception:
        labels, aliases = {}, {}
    out['insights'] = pea_insights.story(ratings, today=today, level=level, labels=labels, team=_pea_on_team(ratings, aliases))
    out['insightsLevel'] = level
    resp = jsonify(out)
    resp.headers['Cache-Control'] = 'no-store'
    return resp

# ===== LEVELSET NOTES (directors only) =====
# The notes raters write on a PEA in Levelset. Kept on the server, outside
# the app state (no state route reads this path), and handed out one person
# at a time to director sessions only. {key: {id, at, employee, position,
# leader, overall, text, tags}}; kept LEVELSET_NOTES_KEEP_DAYS.
# tags (Tim, Oct 17 2026): the parts of a note a director tagged to a PEC
# pillar, [{id, text, pillars: ['tl:engage'], at}], so one note can
# evidence several pillars with different sentences. A re-sync rewrites the
# note's own fields and keeps its tags.
LEVELSET_NOTES_PATH = 'levelsetNotes'
LEVELSET_NOTES_KEEP_DAYS = 400
LEVELSET_TAG_MAX = 20                 # tags on one note
LEVELSET_TAG_TEXT_MAX = 1500
_PILLAR_TAG = re.compile(r'^[a-z0-9]{1,20}:[a-z0-9]{1,20}$')
_NOTE_KEY = re.compile(r'^[0-9a-f]{20}$')

def _note_key(n):
    raw = n.get('id') or '|'.join(str(n.get(k) or '') for k in ('at', 'employee', 'position', 'leader'))
    return hashlib.sha1(raw.encode('utf-8')).hexdigest()[:20]

def _person_key(name):
    return ' '.join(str(name or '').lower().split())

def _save_levelset_notes(notes):
    ref = db.reference(LEVELSET_NOTES_PATH)
    stored = ref.get() or {}
    cutoff = (datetime.now(levelset_sync.STORE_TZ) - timedelta(days=LEVELSET_NOTES_KEEP_DAYS)).strftime('%Y-%m-%dT%H:%M')
    changes = {k: None for k, v in stored.items() if not isinstance(v, dict) or str(v.get('at') or '') < cutoff}
    for n in notes:
        k = _note_key(n)
        if n['at'] < cutoff:
            continue
        old = stored.get(k) if isinstance(stored.get(k), dict) else None
        if old is None or any(old.get(f) != n.get(f) for f in n):
            changes[k] = dict(n, tags=old['tags']) if old and isinstance(old.get('tags'), list) else n
    if changes:
        ref.update(changes)
    _pea_saved_notes_cache['at'] = 0.0        # My PEAs reads them again

def _squash(text):
    return ' '.join(str(text or '').split())

def _note_tags(rec):
    return [t for t in (rec.get('tags') or []) if isinstance(t, dict) and isinstance(t.get('text'), str)
            and isinstance(t.get('pillars'), list)] if isinstance(rec, dict) else []

def _note_out(key, v):
    return dict({k: v.get(k) for k in ('at', 'position', 'leader', 'overall', 'text')}, key=key,
                tags=[{k: t.get(k) for k in ('id', 'text', 'pillars', 'at')} for t in _note_tags(v)])

@app.route('/api/me/pea')
def my_pea():
    """The signed-in person's own PEA scores (pea_mine.py), for their Right
    Now card: only theirs, only per position, never a rater or a note. A
    session without a name (the shared PINs, nobody) gets none. Tim viewing
    as someone (View as) gets that person's, with ?as=."""
    as_name = str(request.args.get('as') or '').strip()[:80]
    if as_name and _may_view_as() and (_view_as_within('director') or _name_key(as_name) not in _director_names()):
        name = as_name
    else:
        me = _pass_me()
        if not me or me['id'] == 'director':
            return jsonify({'name': None, 'positions': []})
        name = me['name']
    sections = _read_sections() or {}
    resp = jsonify(pea_mine.scores_for(sections.get('pea'), name))
    resp.headers['Cache-Control'] = 'no-store'
    return resp

@app.route('/api/setups/pea')
def setups_pea():
    """What Set Ups shows a Team Lead about the person they're placing (Tim,
    Nov 22 2026): the ratings cut down by pea_mine.lead_view (no raters, no
    leader's scores). Team Leads signed in with their own PIN, and up; the
    saved 'pea' section itself still goes to manager sessions only. Trainers
    too since Dec 24 2026: who could cover a spot, on the view for each role
    (setups-view.js); they already read these scores on PEAs."""
    if not _trainer_or_up():
        return jsonify({'error': 'Trainers and up: sign in with your clock-in PIN.'}), 403
    resp = jsonify(pea_mine.lead_view((_read_sections() or {}).get('pea')))
    resp.headers['Cache-Control'] = 'no-store'
    return resp

@app.route('/api/pea/team')
def pea_team():
    """The ratings behind the Team and Raters boards on the PEAs page, for a
    Team Lead (Tim, Dec 4 2026: "Team Leads and up"; pea_mine.team_view). A
    manager session has them already in the saved 'pea' section. Read from
    the kept copy of the saved state, so it costs the database nothing."""
    if not _lead_or_up():
        return jsonify({'error': 'Team Leads and up: sign in with your clock-in PIN.'}), 403
    resp = jsonify(pea_mine.team_view((_read_sections() or {}).get('pea')))
    resp.headers['Cache-Control'] = 'no-store'
    return resp

# ===== MY PEAS (Tim, Dec 13 2026) =====
# Every rating of one person: date, position, overall, the five step scores
# and who gave it (Tim: "Yes see who rated them"). The rater's note only for
# Trainers and up, and never on their own ratings (Tim: "no on team members
# viewing notes, but fellow trainers should be able to read notes
# submitted"). Your own for everyone signed in by name; anyone's for
# Trainers and up. Under View as it answers as the person viewed (_seen_me),
# so their own profile shows no notes, as it would for them. Read from the
# kept copy of the saved state and Levelset's live read (kept 90 s); the
# saved notes are read at most every PEA_NOTES_FRESH seconds, and only when
# someone who may read them asks.
PEA_NOTE_ROLES = ('trainer', 'lead', 'admin', 'director')
PEA_NOTES_FRESH = 15 * 60
_pea_saved_notes_cache = {'at': 0.0, 'notes': []}

def _pea_saved_notes():
    now = time.time()
    if now - _pea_saved_notes_cache['at'] < PEA_NOTES_FRESH:
        return _pea_saved_notes_cache['notes']
    try:
        stored = db.reference(LEVELSET_NOTES_PATH).get() or {}
        notes = [{k: v.get(k) for k in ('at', 'employee', 'position', 'leader', 'text')}
                 for v in stored.values() if isinstance(v, dict) and v.get('text')]
    except Exception as e:
        print(f'[MY PEAS] notes not read: {type(e).__name__}')
        return _pea_saved_notes_cache['notes']
    _pea_saved_notes_cache.update(at=now, notes=notes)
    return notes

def _pea_reads_notes(me):
    """Trainers and up: a director, the Admin Team, the manager PIN, a Team
    Lead or a Trainer. Under View as, the role being viewed."""
    if not me:
        return False
    if not me.get('seen') and session.get('manager'):
        return True
    return me.get('role') in PEA_NOTE_ROLES

@app.route('/api/pea/history')
def pea_history():
    me = _seen_me()
    if not me:
        return jsonify({'error': 'Sign in with your clock-in PIN to see your PEAs.'}), 403
    reader = _pea_reads_notes(me)
    want = re.sub(r'\s+', ' ', str(request.args.get('name') or '')).strip()[:80]
    nameless = me['id'] == 'director' and not me.get('seen')        # the shared PINs carry no name
    own = not want or (not nameless and _turnover_key(want) == _turnover_key(me['name']))
    if own and nameless:
        return jsonify({'name': None, 'ratings': [], 'labels': {}, 'own': True, 'notes': False})
    if not own and not reader:
        return jsonify({'error': 'Your own PEAs only. Trainers and up can look at a teammate’s.'}), 403
    who = me['name'] if own else want
    live, live_notes = [], []
    token = levelset_sync.configured_token()
    if token:
        try:
            got, _, _ = _pea_board_ratings(token)
            live, live_notes = got or [], _pea_board_cache.get('notes') or []
        except Exception as e:
            print(f'[MY PEAS] Levelset not read: {type(e).__name__}')
    notes = live_notes + _pea_saved_notes() if reader and not own else ()
    out = pea_mine.history_for((_read_sections() or {}).get('pea'), who, live=live, notes=notes)
    out.update(own=own, notes=bool(reader and not own))
    if own and me.get('role') == 'trainer':
        # A Trainer finds a teammate here (Team Leads and up have Profiles' list).
        try:
            out['people'] = sorted(p['name'] for p in _pass_people() if _turnover_key(p['name']) != _turnover_key(me['name']))
        except Exception:
            out['people'] = []
    resp = jsonify(out)
    resp.headers['Cache-Control'] = 'no-store'
    return resp

# Latest notes on the PEAs page (Tim, Dec 13 2026: the deep dive is written
# in Levelset's notes box, one submission, in place of the chat): the PEAs
# with a note from the last two weeks, newest first, for those My PEAs lets
# read notes (_pea_reads_notes), never the notes about themselves, only
# people on the team today. Nothing new is kept: Levelset's live read (90 s)
# and the saved notes (_pea_saved_notes, every 15 minutes at most).
@app.route('/api/pea/notes/latest')
def pea_notes_latest():
    me = _seen_me()
    if not me or not _pea_reads_notes(me):
        return jsonify({'error': 'PEA notes are for Trainers and up.'}), 403
    live, live_notes, at = [], [], 0
    token = levelset_sync.configured_token()
    if token:
        try:
            got, at, _ = _pea_board_ratings(token)
            live, live_notes = got or [], _pea_board_cache.get('notes') or []
        except Exception as e:
            print(f'[PEA NOTES] Levelset not read: {type(e).__name__}')
    try:
        pea = (_read_sections() or {}).get('pea') or {}
        labels = (pea.get('peaRatings') or {}).get('labels') or {}
        aliases = pea.get('peaNameAliases') or {}
    except Exception:
        labels, aliases = {}, {}
    notes = list(live_notes) + list(_pea_saved_notes())
    nameless = me['id'] == 'director' and not me.get('seen')
    items = pea_feed.latest(notes, live, today=datetime.now(levelset_sync.STORE_TZ).date(),
                             reader=None if nameless else me['name'], team=_pea_on_team(notes, aliases),
                             labels=labels, aliases=aliases)
    resp = jsonify({'notes': items, 'days': pea_feed.DAYS, 'fetchedAt': int(at * 1000) if at else None})
    resp.headers['Cache-Control'] = 'no-store'
    return resp

# The PEA scores board (Tim, Dec 23 2026: "Build it as mocked up"; pea_scores.py):
# People / Position / Leaders as Levelset's own board shows them, for whoever
# opens the PEAs page (Trainers and up). Leaders for Team Leads and up, as
# Raters; a director's PEAs given show to directors only (Raters' rule, Dec
# 19 2026). No notes here: a tap reads /api/pea/history, My PEAs' rule. The
# saved ratings and Levelset's live read (kept 90 s); nothing stored.
import pea_scores

@app.route('/api/pea/scores')
def pea_scores_get():
    if not _signed_in_by_name():
        return jsonify({'error': 'Sign in with your clock-in PIN to see the PEA scores.'}), 403
    if not _trainer_or_up():
        return jsonify({'error': 'The store’s PEAs are for Trainers and up.'}), 403
    me = _seen_me() or {}
    live = []
    token = levelset_sync.configured_token()
    if token:
        try:
            got, _, _ = _pea_board_ratings(token)
            live = got or []
        except Exception as e:
            print(f'[PEA SCORES] Levelset not read: {type(e).__name__}')
    pea = (_read_sections() or {}).get('pea') or {}
    aliases = pea.get('peaNameAliases') if isinstance(pea.get('peaNameAliases'), dict) else {}
    rows = pea_scores.gather(pea, live)
    team = _pea_on_team(rows, aliases)
    # Under View as, the role viewed (a look only: never more than the viewer's own).
    raters = me.get('role') in ('lead', 'admin', 'director') if me.get('seen') else _lead_or_up()
    # A director by name; the shared manager PIN ('manager') is not (Raters' rule).
    director = me.get('role') == 'director'
    hidden = set()
    if raters and not director:
        leaders = sorted({r['leader'] for r in rows if r['leader']})
        hidden = pea_mine.on_team(leaders, sorted(_director_names()), aliases) or set()
    out = pea_scores.board(pea, live, today=datetime.now(levelset_sync.STORE_TZ).date(), team=team,
                           raters=raters, hidden_raters=hidden)
    if token:
        out['levelsetUrl'] = f'https://app.levelset.io/public/positional-excellence/{token}'
    resp = jsonify(out)
    resp.headers['Cache-Control'] = 'no-store'
    return resp

NEW_HIRE_DAYS = 30

NEW_HIRE_HOME_DAYS = 60   # Home's "new hires on today" line; the New Hires page's window (trainee_hours.TRAINEE_DAYS)

def new_hire_days(profiles, today, days=NEW_HIRE_DAYS):
    """[{name, day}] for everyone whose Our Team hire date puts them in their
    first `days` days on `today` (day 1 is the hire date). Only the
    name and the day number: never the date, the birthday or the notes."""
    out = []
    try:
        t = datetime.strptime(today, '%Y-%m-%d').date()
    except (TypeError, ValueError):
        return out
    for prof in (profiles or {}).values() if isinstance(profiles, dict) else ():
        if not isinstance(prof, dict) or not prof.get('name'):
            continue
        try:
            hired = datetime.strptime(str(prof.get('hireDate') or ''), '%Y-%m-%d').date()
        except ValueError:
            continue
        day = (t - hired).days + 1
        if 1 <= day <= days:
            out.append({'name': str(prof['name']), 'day': day})
    return sorted(out, key=lambda p: (p['day'], p['name']))

# Who is in training right now, the one answer every page reads (Tim, Dec 17
# 2026: "address the disunity between profiles, new hires, pin reports"; he
# picked "Build it as proposed"). New Hires' own report: Day 1 their first
# shift, the first 60 days, the Profiles mark (In training off, Done
# training) and the schedule name picked for them; the roster's "In
# training" tag counts too unless the mark says no. Set Ups' New tag, Home's
# new hire card and line, the huddle and a trainer's Home all read it. Kept
# TRAINING_NOW_SECONDS, dropped when a profile is saved.
TRAINING_NOW_SECONDS = 120
_training_now_cache = {'data': None, 'at': 0.0, 'day': None}

def _left_team(profiles, rosters, today):
    """Everyone new who has left, as Profiles and the schedule spell them
    (Tim, Dec 22 2026: "if we offboard somebody, its not removing them from
    the new hires list"): a logged departure past its last day, or off the
    PIN list and still waiting to be explained. Someone who gave notice stays
    through their last day; a PIN put on file since brings them back
    (_departed). A log that can't be read hides nobody."""
    try:
        data = _turnover_all()
        pins = _auth_lists().get('pins') or {}
        gone = [d['name'] for d in _departed(data, pins).values() if d['lastDay'] < today]
        gone += [d['name'] for d in (data.get('departures') or {}).values()
                 if isinstance(d, dict) and d.get('status') == 'pending' and d.get('name') and not _pins_of(pins, d['name'])]
        return trainee_hours.left_names(gone, profiles, rosters, [v.get('name') for v in pins.values() if isinstance(v, dict)])
    except Exception as e:
        print(f'[NEW HIRES] departures not read: {type(e).__name__}')
        return []

def _training_now(today=None):
    """{people: [{name, day, side}], off: [names], plan: [...], firstWeeks: [{name, weeks}]}."""
    today = today or _turnover_today()
    c = _training_now_cache
    if (c['data'] is not None and c['day'] == today and c.get('src') is db.reference
            and time.monotonic() - c['at'] < TRAINING_NOW_SECONDS):
        return c['data']
    profiles = _profiles_all()
    people, plan, firsts = None, [], []
    left = []
    try:
        ready = _ensure_cache()
        set_ups, rosters, history = _trainee_hours_live() if ready else ({}, {}, {})
        left = _left_team(profiles, rosters, today)
        if ready:
            people = trainee_hours.report(profiles, set_ups, rosters, history, _trainee_hours_kept(), today,
                                          plans=_trainee_plans(), left=left)['people']
            plan = trainee_hours.plans_ahead(people, today)
            # When each position's first week ends: a trainer after it isn't asked for.
            firsts = [{'name': p['name'], 'weeks': p['firstWeeks']} for p in people if p.get('firstWeeks')]
    except Exception as e:
        print(f'[NEW HIRES] report not read: {type(e).__name__}')
        people, plan, firsts = None, [], []
    if people is None:          # the saved state isn't read yet: hire dates, as before
        people = [p for p in new_hire_days(profiles, today, NEW_HIRE_HOME_DAYS)
                  if trainee_hours.in_training(onboarding.find(profiles, p['name'])[1] or {}) and p['name'] not in left]
    data = dict(onboarding.training_view(people, trainee_hours.training_off(profiles) + left, today), plan=plan, firstWeeks=firsts)
    c.update(data=data, at=time.monotonic(), day=today, src=db.reference)   # src: a test's database is its own
    return data

def _training_people(today=None):
    """[{name, day}] in their first 60 days, from their first shift."""
    try:
        return _training_now(today)['people']
    except Exception as e:
        print(f'[NEW HIRES] training not read: {type(e).__name__}')
        return new_hire_days(_profiles_all(), today or _turnover_today(), NEW_HIRE_HOME_DAYS)

def _training_of(name):
    """One person's own: {day} while in training, {off: true} when marked
    not, else {} (Home's new hire card, team_extras /api/me/extras)."""
    got = _training_now()
    for p in got['people']:
        if trainee_hours._same(p['name'], name) or _turnover_key(p['name']) == _turnover_key(name):
            return {'day': p['day']}
    k, prof = onboarding.find(_profiles_all(), name)
    if prof and not trainee_hours.in_training(prof):
        return {'off': True}
    return {}

@app.route('/api/setups/newhires')
def setups_new_hires():
    """Who is new, for the "New · Day 6" tag on Set Ups (Tim, Dec 1 2026; new-hires.js).
    Team Leads and up get only the names and day numbers of those in
    training: Day 1 their first shift, the first 60 days (Tim, Dec 17 2026:
    one window everywhere; it was 30 from the hire date), and `off`, the
    names marked not in training, so the roster's tag doesn't bring them
    back. `recent` is the same list, for Home's "new hires on today" line. A
    Trainer gets the names and day numbers alone (their trainee's day on Set
    Ups, Dec 24 2026), never anyone's plan."""
    if not _trainer_or_up():
        return jsonify({'error': 'Trainers and up: sign in with your clock-in PIN.'}), 403
    today = _turnover_today()
    try:
        got = _training_now(today)
    except Exception as e:
        print(f'[NEW HIRES] not read: {type(e).__name__}')
        return jsonify({'error': 'Not read, try again.'}), 503
    resp = jsonify({'today': today, 'people': got['people'], 'days': NEW_HIRE_HOME_DAYS,
                    'recent': got['people'], 'recentDays': NEW_HIRE_HOME_DAYS,
                    'off': got['off'], 'plan': got['plan'] if _lead_or_up() else [],
                    'firstWeeks': (got.get('firstWeeks') or []) if _lead_or_up() else []})
    resp.headers['Cache-Control'] = 'no-store'
    return resp

# ===== ONBOARDING A NEW TEAM MEMBER (Dec 17 2026) =====
# One mark on Profiles, set once (onboarding.py): who is new on the PIN list
# and not set up yet, and the one save that sets them up (hire date, the
# schedule's name for them, In training). Directors, the manager PIN, the
# Admin Team and Talent Leaders (`_talent_access`, the proposal's answer).
import onboarding

def _onboarding_waiting():
    turnover = db.reference(TURNOVER_PATH).get() or {}
    pins = db.reference(TEAM_PINS_PATH).get() or {}
    _, rosters, _ = _trainee_hours_live() if _ensure_cache() else (None, {}, None)
    return onboarding.waiting(turnover.get('hires') or {}, pins, _profiles_all(), rosters, _turnover_today(),
                              _profile_key, left=[v.get('name') for v in (_auth_lists().get('outside') or {}).values() if isinstance(v, dict)])

# The checklist (Tim, Dec 21 2026; onboarding.CHECKLIST): ticks only, one
# record a person, for those who keep the people records (`_turnover_access`:
# directors, the manager PIN, the Admin Team; not a Talent Leader, whose area
# leaves paperwork and permits out). No document or number is ever kept.
CHECKLIST_PATH = 'secure/onboardingChecklist'   # {profile key: {ticks: {id: {by, at}}, sizes, completeAt}}

def _onboarding_checklist():
    pins = db.reference(TEAM_PINS_PATH).get() or {}
    records = db.reference(CHECKLIST_PATH).get() or {}
    return onboarding.checklist_people(pins, _profiles_all(), records, _turnover_today(), _profile_key,
                                       outside=[v.get('name') for v in (_auth_lists().get('outside') or {}).values() if isinstance(v, dict)],
                                       now=int(time.time()), goals=_goals_written())

def _goals_written():
    """{profile key: True} for everyone who has written career goals on
    their profile (team_extras GOALS_PATH). Only that they have: the words
    stay on the profile."""
    goals = db.reference(team_extras.GOALS_PATH).get() or {}
    return {k: True for k, v in goals.items() if isinstance(v, dict) and str(v.get('text') or '').strip()} if isinstance(goals, dict) else {}

def _onboarding_check_post(body, by):
    """{name, tick, on} or {name, sizes}: one change to one person's checklist."""
    pins = db.reference(TEAM_PINS_PATH).get() or {}
    listed = {_turnover_key(v.get('name')): v['name'] for v in pins.values() if isinstance(v, dict) and v.get('name')}
    name = listed.get(_turnover_key(body.get('name')))
    if not name:
        raise ValueError(f'{body.get("name") or "Someone"} isn’t on the PIN list.')
    key = _profile_key(name)
    ref = db.reference(f'{CHECKLIST_PATH}/{key}')
    now = int(time.time())
    goals = bool(_goals_written().get(key))
    if 'sizes' in body:
        rec = onboarding.set_sizes(ref.get(), body.get('sizes'), by, now, goals)
    else:
        rec = onboarding.tick(ref.get(), str(body.get('tick') or ''), bool(body.get('on')), by, now, goals)
    ref.set(rec)
    print('[ONBOARDING] checklist: 1')

@app.route('/api/team/onboarding', methods=['GET', 'POST'])
def team_onboarding():
    """GET: {waiting: [...], people: [{name, side}] (the schedule's names)}.
    POST {people: [{name, scheduleName, hireDate, training}]} sets each up;
    POST {name, done: true} marks someone done training."""
    if not _talent_access():
        return jsonify({'error': 'Directors, the admin team and Talent Leaders only.'}), 403
    today = _turnover_today()
    by = str((session.get('user') or {}).get('name') or ('Director' if session.get('manager') else '')).strip()[:80]
    if request.method == 'POST':
        body = request.get_json(silent=True) or {}
        if 'tick' in body or 'sizes' in body:
            if not _turnover_access():
                return jsonify({'error': 'Directors and the admin team keep the checklist.'}), 403
            try:
                _onboarding_check_post(body, by)
            except ValueError as e:
                return jsonify({'error': str(e)}), 400
            try:
                return jsonify({'ok': True, 'checklist': _onboarding_checklist()})
            except Exception as e:
                print(f'[ONBOARDING] checklist not read: {type(e).__name__}')
                return jsonify({'ok': True})
        if body.get('done'):
            name = re.sub(r'\s+', ' ', str(body.get('name') or '')).strip()[:80]
            key, prof = onboarding.find(_profiles_all(), name)
            if not key:
                return jsonify({'error': f'No profile for {name or "them"} yet. Set their hire date in Profiles.'}), 404
            db.reference(f'{PROFILES_PATH}/{key}').set(onboarding.done(prof, today, by, int(time.time())))
            _profiles_changed()
            return jsonify({'ok': True})
        if body.get('notNew'):
            pins = db.reference(TEAM_PINS_PATH).get() or {}
            listed = {_turnover_key(v.get('name')): v['name'] for v in pins.values() if isinstance(v, dict) and v.get('name')}
            name = listed.get(_turnover_key(body.get('name')))
            if not name:
                return jsonify({'error': f'{body.get("name") or "Someone"} isn’t on the PIN list.'}), 400
            ref = db.reference(f'{PROFILES_PATH}/{_profile_key(name)}')
            ref.set(onboarding.not_new(ref.get(), name, by, int(time.time())))
            _profiles_changed()
            print('[ONBOARDING] not new: 1')
            body = {}
        rows = body.get('people') if isinstance(body.get('people'), list) else []
        rows = [r for r in rows if isinstance(r, dict)][:40]
        if not rows and not (request.get_json(silent=True) or {}).get('notNew'):
            return jsonify({'error': 'Who are you setting up?'}), 400
        pins = db.reference(TEAM_PINS_PATH).get() or {}
        listed = {_turnover_key(v.get('name')): v['name'] for v in pins.values() if isinstance(v, dict) and v.get('name')}
        recs = []
        for r in rows:
            name = listed.get(_turnover_key(r.get('name')))
            if not name:
                return jsonify({'error': f'{r.get("name") or "Someone"} isn’t on the PIN list.'}), 400
            ref = db.reference(f'{PROFILES_PATH}/{_profile_key(name)}')
            try:
                recs.append((ref, onboarding.apply(ref.get(), name, r, today, by, int(time.time()))))
            except ValueError as e:
                return jsonify({'error': f'{name}: {e}'}), 400
        for ref, rec in recs:
            ref.set(rec)
        if recs:
            _profiles_changed()
            print(f'[ONBOARDING] set up: {len(recs)}')
    try:
        waiting = _onboarding_waiting()
    except Exception as e:
        print(f'[ONBOARDING] not read: {type(e).__name__}')
        return jsonify({'error': 'Not read, try again.'}), 503
    _, rosters, _ = _trainee_hours_live() if _ensure_cache() else (None, {}, None)
    out = {'today': today, 'waiting': waiting, 'saved': request.method == 'POST',
           'people': onboarding.schedule_people(rosters, today)}
    if _turnover_access():
        try:
            out['checklist'] = _onboarding_checklist()
            out['checkItems'] = onboarding.CHECKLIST
        except Exception as e:
            print(f'[ONBOARDING] checklist not read: {type(e).__name__}')
    resp = jsonify(out)
    resp.headers['Cache-Control'] = 'no-store'
    return resp

@app.route('/api/pea/notes', methods=['POST'])
def pea_notes():
    """One person's Levelset notes, newest first. Director sessions only."""
    if not session.get('manager') or not session.get('director'):
        return jsonify({'error': 'Director sign-in required'}), 403
    name = _person_key((request.get_json(silent=True) or {}).get('name'))
    if not name:
        return jsonify({'error': 'Who?'}), 400
    stored = db.reference(LEVELSET_NOTES_PATH).get() or {}
    notes = sorted(((k, v) for k, v in stored.items() if isinstance(v, dict) and _person_key(v.get('employee')) == name),
                   key=lambda kv: str(kv[1].get('at') or ''), reverse=True)
    return jsonify({'notes': [_note_out(k, v) for k, v in notes]})

@app.route('/api/pea/notes/tag', methods=['POST', 'DELETE'])
def pea_note_tag():
    """Tag part of a Levelset note to PEC pillars (POST {key, text, pillars})
    or remove a tag (DELETE {key, tagId}). Director sessions only. The text
    has to be in the note, so a tag is always the rater's own words."""
    if not session.get('manager') or not session.get('director'):
        return jsonify({'error': 'Director sign-in required'}), 403
    body = request.get_json(silent=True) or {}
    key = str(body.get('key') or '')
    if not _NOTE_KEY.match(key):
        return jsonify({'error': 'Which note?'}), 400
    ref = db.reference(f'{LEVELSET_NOTES_PATH}/{key}')
    rec = ref.get()
    if not isinstance(rec, dict) or not rec.get('text'):
        return jsonify({'error': 'That note isn’t here any more. Sync from Levelset and try again.'}), 404
    tags = _note_tags(rec)
    if request.method == 'DELETE':
        tag_id = str(body.get('tagId') or '')
        tags = [t for t in tags if t.get('id') != tag_id]
    else:
        # The sentences picked (parts), or one stretch of text. Each has to be
        # in the note; non-adjacent sentences are joined with an ellipsis.
        parts = body.get('parts') if isinstance(body.get('parts'), list) else [body.get('text')]
        parts = [_squash(x) for x in parts if isinstance(x, str) and _squash(x)]
        text = ' … '.join(parts)
        pillars = body.get('pillars')
        if not parts or len(parts) > 40 or len(text) > LEVELSET_TAG_TEXT_MAX:
            return jsonify({'error': 'Pick the part of the note to tag.'}), 400
        if any(x not in _squash(rec['text']) for x in parts):
            return jsonify({'error': 'That text isn’t in this note.'}), 400
        if not isinstance(pillars, list) or not pillars or len(pillars) > 12 \
                or not all(isinstance(p, str) and _PILLAR_TAG.match(p) for p in pillars):
            return jsonify({'error': 'Pick at least one pillar.'}), 400
        if len(tags) >= LEVELSET_TAG_MAX:
            return jsonify({'error': f'A note can carry {LEVELSET_TAG_MAX} tags at most.'}), 400
        tags.append({'id': secrets.token_hex(4), 'text': text, 'pillars': sorted(set(pillars)), 'at': int(time.time())})
    ref.update({'tags': tags})
    return jsonify({'success': True, 'note': _note_out(key, dict(rec, tags=tags))})

# ===== STATE ROUTES (sections) =====

# Waste entries a team device needs: today's, for the tracker's counts.
# The history behind the dashboard goes to manager sessions only.
WASTE_TEAM_WINDOW_MS = 2 * 24 * 60 * 60 * 1000

def _section_for_session(name, data):
    if name == 'waste' and not session.get('manager') and isinstance(data, dict) and isinstance(data.get('entries'), list):
        cutoff = int(time.time() * 1000) - WASTE_TEAM_WINDOW_MS
        return {**data, 'entries': [e for e in data['entries'] if isinstance(e, dict) and isinstance(e.get('ts'), (int, float)) and e['ts'] >= cutoff]}
    return data

def _state_reply(names):
    """Sections (as JSON strings), every section's version, and the build.
    Private sections go to manager sessions only; the waste log is trimmed
    to recent entries for team devices."""
    if _locked_out():
        # A phone nobody signed in on, with sign-in required: what Our Why
        # and Home's greeting read, nothing operational (ACTIVE EMPLOYEES ONLY).
        data = (_cache.get('manager') or {}).get('data') or {}
        ver = (_cache.get('manager') or {}).get('ver')
        return {'sections': {'manager': _dumps({k: data[k] for k in OPEN_KEYS if k in data})} if 'manager' in names else {},
                'versions': {'manager': f'{ver}{OPEN_VERSION_SUFFIX}'} if ver is not None else {},
                'build': BUILD, 'now': int(time.time() * 1000), 'locked': True}
    shown = lambda name: session.get('manager') or name not in PRIVATE_SECTIONS
    return {
        # A section never saved yet (nothing in the cache) goes back empty.
        'sections': {name: _dumps(_section_for_session(name, (_cache.get(name) or {}).get('data') or {})) for name in names if shown(name)},
        'versions': {name: entry['ver'] for name, entry in _cache.items() if shown(name)},
        'build': BUILD,
        'now': int(time.time() * 1000),   # the shared clock for timers (serverNow)
    }

# ===== LISTS: THE LEADERS' TALLY AND THE 14-DAY TRIM (Nov 23 2026) =====
# Once a day (list_tally.py has the rules): each finished day's Zone Resets
# become one small record per handoff (its Lead Captain, items done, items in
# all), kept for good under lists/tally; only then ticks and finished breaks
# older than 14 days leave the saved sections, which every tick used to carry
# to the database and back to every phone. Before the first trim the three
# sections are copied whole to backups/preTrim. Runs in the background off a
# load or a sync, never before the server has been up ten minutes (clear of a
# deploy's overlap), and never fails a request.
import list_tally

PRE_TRIM_BACKUP = 'backups/preTrim'
LISTS_UPKEEP_AFTER_BOOT_SECONDS = 600
_lists = {'day': None, 'running': False, 'tally': None}

def _lists_tally():
    """Every day's record, read from Firebase once and kept in memory."""
    if _lists['tally'] is None:
        got = db.reference(list_tally.TALLY_PATH).get()
        _lists['tally'] = got if isinstance(got, dict) else {}
    return _lists['tally']

def _lists_zones_from_backup(tally, sections):
    """Once: the days trimmed before a record carried its zones (the first
    trim, Nov 23 2026) get them from the copy taken before that trim. Only
    days whose ticks the hub no longer holds; a day it still holds gets its
    zones from the ordinary run. Marked done only when it ran through."""
    if db.reference(f'{ONCE_PATH}/tallyZonesFromBackup').get():
        return
    backed = _parse_section(db.reference(f'{PRE_TRIM_BACKUP}/ops').get()) or {}
    old_ticks = backed.get('zoneChecklistState') if isinstance(backed.get('zoneChecklistState'), dict) else {}
    held = (sections.get('ops') or {}).get('zoneChecklistState') or {}
    filled = 0
    for day, ticks in sorted(old_ticks.items()):
        if day in held or not isinstance(tally.get(day), dict):
            continue
        rec = list_tally.with_zones(tally[day], ticks)
        if rec != tally[day]:
            db.reference(f'{list_tally.TALLY_PATH}/{day}').set(rec)
            tally[day] = rec
            filled += 1
    db.reference(f'{ONCE_PATH}/tallyZonesFromBackup').set(int(time.time()))
    if filled:
        print(f"[LISTS] zones filled in from the pre-trim copy: {filled} day(s)")

def _lists_upkeep(today):
    """One run. Returns (days written to the tally, sections trimmed)."""
    tally = _lists_tally()
    with _state_lock:
        sections = {name: (_cache.get(name) or {}).get('data') or {} for name in ('ops', 'setups', 'history')}
    _lists_zones_from_backup(tally, sections)
    todo = list_tally.plan(sections, today, tally)
    for day, rec in todo['tally'].items():
        db.reference(f'{list_tally.TALLY_PATH}/{day}').set(rec)       # the record first: a trim never runs ahead of it
        tally[day] = rec
    trimmed = []
    if todo['ops']:
        if not db.reference(f'{ONCE_PATH}/preTrimBackup').get():
            raw = db.reference(STATE_ROOT).get()
            if not isinstance(raw, dict):
                raise RuntimeError('nothing stored to back up')
            for name in ('ops', 'setups', 'history'):
                if raw.get(name) is not None:
                    db.reference(f'{PRE_TRIM_BACKUP}/{name}').set(raw[name])
            db.reference(f'{ONCE_PATH}/preTrimBackup').set(int(time.time()))
        with _state_lock:
            for name, ops in todo['ops'].items():
                entry = _cache.get(name)
                if not entry:
                    continue
                fresh = apply_ops(entry['data'], ops)
                if canon(fresh) != entry['canon']:
                    _write_section(name, fresh, ops)
                    trimmed.append(name)
    return sorted(todo['tally']), trimmed

def _lists_upkeep_if_due():
    today = datetime.now(levelset_sync.STORE_TZ).date().isoformat()
    with _state_lock:
        if _lists['running'] or _lists['day'] == today or _cache_cold() or time.monotonic() - _booted_at < LISTS_UPKEEP_AFTER_BOOT_SECONDS:
            return
        _lists['running'] = True
    def run():
        try:
            days, trimmed = _lists_upkeep(today)
            _lists['day'] = today
            if days or trimmed:
                print(f"[LISTS] tally: {len(days)} day(s) written; trimmed: {', '.join(trimmed) or 'nothing'}")
        except Exception as e:
            print(f"[LISTS] upkeep not done: {type(e).__name__}: {e}")
        try:
            done = _systems_daily_upkeep()            # its own try, like the hours below
            if done:
                print(f"[SYSTEMS] daily: {len(done)} day(s) written")
        except Exception as e:
            print(f"[SYSTEMS] daily not written: {type(e).__name__}: {e}")
        try:
            written = _trainee_hours_upkeep(today)    # its own try: never holds up the tally
            if written:
                print(f"[TRAINEE HOURS] {len(written)} day(s) written")
        except Exception as e:
            print(f"[TRAINEE HOURS] not written: {type(e).__name__}: {e}")
        finally:
            _lists['running'] = False
    threading.Thread(target=run, daemon=True).start()

@app.route('/api/lists/tally')
def lists_tally():
    """Each Lead Captain's Zone Reset lists, added up (directors). ?since=YYYY-MM-DD."""
    if not session.get('manager'):
        return jsonify({'error': 'Directors only.'}), 403
    since = request.args.get('since') or None
    if since and not re.match(r'^\d{4}-\d{2}-\d{2}$', since):
        return jsonify({'error': 'since must be YYYY-MM-DD'}), 400
    try:
        tally = _lists_tally()
    except Exception as e:
        print(f"[LISTS] tally not read: {type(e).__name__}")
        return jsonify({'error': 'Could not read the tally'}), 503
    resp = jsonify({'days': len([d for d in tally if not since or d >= since]), 'leaders': list_tally.scores(tally, since),
                    'zones': list_tally.zone_scores(tally, since)})
    resp.headers['Cache-Control'] = 'no-store'
    return resp

# ===== NEW HIRES: HOURS AT EACH POSITION (trainee_hours.py; Tim, Dec 2 2026) =====
# "Track the number of hours each trainee works in each position during
# their first 60 days." Worked out from Set Ups (where) and the rosters
# (when); nobody types anything. Set Ups and the rosters hold two weeks, so
# once a day, with the lists upkeep, each finished day they still hold is
# written for good under training/hours/<date>, never a saved-state section.
# The page is for those who see hire dates in Our Team (directors, the
# manager PIN, the Admin Team); it shows day numbers, not the dates.
import trainee_hours
_trainee_kept = {'days': None, 'plans': None, 'trainers': None}

def _trainee_hours_kept(since=None):
    """The written days, from Firebase once and then in memory."""
    if _trainee_kept['days'] is None:
        got = db.reference(trainee_hours.HOURS_PATH).get()
        _trainee_kept['days'] = got if isinstance(got, dict) else {}
    kept = _trainee_kept['days']
    return {d: r for d, r in kept.items() if not since or d >= since}

def _trainee_trainers_kept():
    """Who trained whom each written day, from Firebase once and then in memory."""
    if _trainee_kept['trainers'] is None:
        got = db.reference(trainee_hours.TRAINERS_PATH).get()
        _trainee_kept['trainers'] = got if isinstance(got, dict) else {}
    return _trainee_kept['trainers']

def _train_pairs():
    with _state_lock:
        pairs = ((_cache.get('setups') or {}).get('data') or {}).get('trainPairs')
    return pairs if isinstance(pairs, dict) else {}

def _trainee_plans():
    """Each new hire's own rotation, from Firebase once and then in memory."""
    if _trainee_kept['plans'] is None:
        got = db.reference(trainee_hours.PLANS_PATH).get()
        _trainee_kept['plans'] = got if isinstance(got, dict) else {}
    return _trainee_kept['plans']

def _trainee_hours_live():
    with _state_lock:
        set_ups = ((_cache.get('setups') or {}).get('data') or {}).get('posAssignments') or {}
        rosters = (_cache.get('rosters') or {}).get('data') or {}
        history = ((_cache.get('history') or {}).get('data') or {}).get('setupHistory') or {}
    return set_ups, {'foh': rosters.get('fohRoster') or {}, 'boh': rosters.get('bohRoster') or {}}, history

def _trainee_hours_upkeep(today):
    set_ups, rosters, _ = _trainee_hours_live()
    kept = _trainee_hours_kept()
    todo = trainee_hours.plan(set_ups, rosters, today, kept)
    for day, rows in todo.items():
        db.reference(f'{trainee_hours.HOURS_PATH}/{day}').set(rows)
        kept[day] = rows
    # Who trained whom, kept for good: Set Ups' day picks go after two weeks.
    trainers = _trainee_trainers_kept()
    for day, rec in trainee_hours.trainers_plan(_train_pairs(), set_ups, rosters, today, trainers).items():
        db.reference(f'{trainee_hours.TRAINERS_PATH}/{day}').set(rec)
        trainers[day] = rec
    return sorted(todo)

def _new_hire_peas(pea, notes=None, reader=None):
    """(pea_of, source) for New Hires: each new hire's PEAs, from Levelset
    itself when it answers (the PEA Scores page's read, kept 90 seconds), so
    a shift's PEA shows without anyone syncing; else the last sync saved in
    the 'pea' section. A name is matched the hub's one way
    (pea_mine.match_name: a link made in Name Matching, the same name, else
    one loose match and only one), so a PEA never lands on the wrong person
    (the Nov 24 2026 mix-up). Tim, Dec 3 2026: "verify if a pea was
    completed for their corresponding shifts".

    notes: the rater's notes, handed in only for someone My PEAs lets read
    them (_pea_reads_notes; Tim, Dec 17 2026: "attach the score and notes
    from the PEA"). Each goes on its rating the way My PEAs puts it there
    (pea_mine.history_for), never on the reader's own ratings."""
    pea = pea if isinstance(pea, dict) else {}
    aliases = pea.get('peaNameAliases') if isinstance(pea.get('peaNameAliases'), dict) else {}
    token = levelset_sync.configured_token()
    live = _pea_board_ratings(token)[0] if token else None

    def with_notes(name, who, got):
        if not notes or not who or not got or (reader and _turnover_key(reader) in (_turnover_key(name), _turnover_key(who))):
            return got
        h = pea_mine.history_for(pea, who, live=live or (), notes=notes)
        by = {(pea_mine._minute(r['at']), r['position'], r['rater']): r['note'] for r in h['ratings'] if r.get('note')}
        return [r + (by.get((pea_mine._minute(r[0]), r[1], r[3] if len(r) > 3 else '')) or '',) for r in got]

    if live is not None:
        names = sorted({r['employee'] for r in live if r.get('employee')})
        def pea_of(name):
            who = pea_mine.match_name(name, names, aliases)
            got = sorted((r['at'], r['position'], r['overall'], r.get('leader') or '')
                         for r in live if who and r.get('employee') == who)
            return {'name': who, 'ratings': with_notes(name, who, got)}
        return pea_of, 'levelset'
    ratings = pea.get('peaRatings') if isinstance(pea.get('peaRatings'), dict) else {}
    names = [n for n in (ratings.get('names') or []) if isinstance(n, str)]
    def saved_of(name):
        who = pea_mine.match_name(name, names, aliases)
        got = pea_mine.ratings_for(pea, name, with_rater=True) if who else []
        return {'name': who, 'ratings': with_notes(name, who, got)}
    return saved_of, ('saved' if names else None)

@app.route('/api/newhires/hours')
def new_hire_hours():
    """Each new hire in their first 60 days: hours at each position so far."""
    if not _talent_access():
        return jsonify({'error': 'Directors, the admin team and Talent Leaders only.'}), 403
    if not _ensure_cache():
        return jsonify({'error': 'Not read, try again.'}), 503
    today = _turnover_today()
    try:
        profiles = _profiles_all()
        kept = _trainee_hours_kept()
        plans = _trainee_plans()
        kept_trainers = _trainee_trainers_kept()
    except Exception as e:
        print(f'[TRAINEE HOURS] not read: {type(e).__name__}')
        return jsonify({'error': 'Not read, try again.'}), 503
    set_ups, rosters, history = _trainee_hours_live()
    pea = (_read_sections() or {}).get('pea')
    # Call-ins and no-shows from Off the roster, for the shifts they were
    # scheduled for (roster_off_api.py); the board still draws without them.
    off = []
    store = app.extensions.get('roster_off_store')
    if store is not None:
        try:
            store.ensure()
            off = list(roster_off_api.fold(store.events.values()).values())
        except roster_off_api.Unavailable:
            pass
    # The rater's note on each PEA (Tim, Dec 17 2026), for those My PEAs
    # lets read notes: Trainers and up, never on their own ratings.
    me = _seen_me()
    reads = _pea_reads_notes(me)
    notes = None
    if reads:
        live_notes = []
        if levelset_sync.configured_token():
            live_notes = list(_pea_board_cache.get('notes') or [])
        notes = live_notes + list(_pea_saved_notes())
    pea_of, pea_source = _new_hire_peas(pea, notes=notes, reader=(me or {}).get('name') if me and not (me['id'] == 'director' and not me.get('seen')) else None)
    out = trainee_hours.report(profiles, set_ups, rosters, history, kept, today,
                               off=off, plans=plans, pea_of=pea_of, pea_source=pea_source,
                               pairs=_train_pairs(), kept_trainers=kept_trainers,
                               left=_left_team(profiles, rosters, today))
    out['today'] = today
    out['peaNotes'] = bool(reads)
    resp = jsonify(out)
    resp.headers['Cache-Control'] = 'no-store'
    return resp

@app.route('/api/newhires/plan', methods=['POST'])
def new_hire_plan():
    """Set one new hire's own rotation (Tim, Dec 2 2026, the New Hire Journey
    page), or {reset: true} to go back to the default. Those who see the
    page set it."""
    if not _talent_access():
        return jsonify({'error': 'Directors, the admin team and Talent Leaders only.'}), 403
    body = request.get_json(silent=True) or {}
    name = re.sub(r'\s+', ' ', str(body.get('name') or '')).strip()[:80]
    key = trainee_hours.plan_key(name)
    if not key:
        return jsonify({'error': 'Whose plan?'}), 400
    try:
        plans = _trainee_plans()
        if body.get('reset'):
            db.reference(f'{trainee_hours.PLANS_PATH}/{key}').delete()
            plans.pop(key, None)
            return jsonify({'ok': True})
        side = body.get('side')
        weeks = trainee_hours.clean_plan(side, body.get('weeks'))
        if not weeks:
            return jsonify({'error': 'Pick a position for every week.'}), 400
        user = session.get('user') if isinstance(session.get('user'), dict) else {}
        me = user.get('name') or ('Manager' if session.get('manager') else '')
        rec = {'name': name, 'side': side, 'weeks': weeks, 'by': str(me)[:80], 'at': int(time.time() * 1000)}
        db.reference(f'{trainee_hours.PLANS_PATH}/{key}').set(rec)
        plans[key] = rec
    except Exception as e:
        print(f'[TRAINEE PLAN] not saved: {type(e).__name__}')
        return jsonify({'error': 'Not saved, try again.'}), 503
    return jsonify({'ok': True})

@app.route('/api/state/load', methods=['POST'])
def state_load():
    try:
        # From memory (see _cache above); Firebase only when cold, and now and
        # then in the background.
        _ensure_cache(migrate=True)
        _refresh_if_due()
        _lists_upkeep_if_due()
        _leads_if_due()
        with _state_lock:
            reply = _state_reply(list(_cache))
        reply['page'] = _page_now()   # an old copy of the page reloads itself (storage.js hubOldCopy)
        return jsonify(reply)
    except Exception as e:
        print(f"[STATE LOAD ERROR] {e}")
        return jsonify({'error': 'Load failed'}), 500

@app.route('/api/state/sync', methods=['POST'])
def state_sync():
    """What changed since the page last heard: only the sections whose
    version differs from the ones the page has. With "only" (a list of
    section names), just those sections are checked, e.g. Set Ups' Refresh
    asking for the set up and roster alone. Served from memory: no
    Firebase read."""
    body = request.get_json(silent=True) or {}
    have = body.get('versions')
    if not isinstance(have, dict):
        return jsonify({'error': 'versions required'}), 400
    only = body.get('only')
    if only is not None and (not isinstance(only, list) or not all(isinstance(n, str) for n in only)):
        return jsonify({'error': 'only must be a list of section names'}), 400
    try:
        if not _ensure_cache():
            # Still says when the phone is locked out, or it would load the page again each time.
            return jsonify({'sections': {}, 'versions': {}, 'build': BUILD, 'now': int(time.time() * 1000), **({'locked': True} if _locked_out() else {})})
        _refresh_if_due()
        _lists_upkeep_if_due()
        _leads_if_due()
        with _state_lock:
            # A phone locked out holds the cut-down copy's version (ACTIVE EMPLOYEES ONLY).
            mark = OPEN_VERSION_SUFFIX if _locked_out() else ''
            names = [n for n in _cache if have.get(n) != f"{_cache[n]['ver']}{mark}" and (only is None or n in only)]
            deltas = _state_deltas(have, names) if body.get('deltas') is True and not mark else {}
            reply = _state_reply([n for n in names if n not in deltas])
            if deltas:
                reply['deltas'] = deltas
            return jsonify(reply)
    except Exception as e:
        print(f"[STATE SYNC ERROR] {e}")
        return jsonify({'error': 'Sync failed'}), 500

# Who leads each daypart is the server's to write (Tim, Dec 24 2026; daypart_leads.py
# names them and keeps every change: who, when, why). A page's save goes through
# without its Lead Captain changes, whoever sent it, and the page gets Set Ups
# back so it shows who really leads. Only clearing a day that is over (the
# two-week trim) still comes from a page.
LEAD_CAPTAIN_SUFFIX = '||Lead Captain'

def _lead_captain_ops(ops, current):
    """ops with every change to a Lead Captain taken out, and whether any was.
    A change to the whole set up list becomes changes spot by spot, so the
    Lead Captains in it stay as saved."""
    saved = current.get('posAssignments') if isinstance(current.get('posAssignments'), dict) else {}
    today = _turnover_today()
    held = lambda k, gone: k.endswith(LEAD_CAPTAIN_SUFFIX) and not (gone and k.split('||')[1] < today)
    out, dropped = [], False
    for op in ops:
        path = op['p']
        if path[0] != 'posAssignments':
            out.append(op)
        elif len(path) >= 2:
            if held(path[1], op['o'] == 'del'):
                dropped = True
            else:
                out.append(op)
        elif any(k.endswith(LEAD_CAPTAIN_SUFFIX) for k in saved) or any(k.endswith(LEAD_CAPTAIN_SUFFIX) for k in op.get('v') or {}):
            whole = op.get('v') if op['o'] == 'set' and isinstance(op.get('v'), dict) else {}
            for k in sorted(set(saved) | set(whole)):
                if held(k, k not in whole):
                    dropped = dropped or whole.get(k) != saved.get(k)
                elif k in whole:
                    if saved.get(k) != whole[k]:
                        out.append({'o': 'set', 'p': ['posAssignments', k], 'v': whole[k]})
                else:
                    out.append({'o': 'del', 'p': ['posAssignments', k]})
        else:
            out.append(op)
    return out, dropped

# ===== WHO MAY CHANGE WHAT, AND WHO DID IT (TIM-90; Tim, Oct 25 2026) =====
# With sign-in required (Manage → Settings), a save keeps only what its
# sign-in may change; the rest is dropped and the page gets those sections
# back (never a refused save, so an older page settles instead of retrying):
#  - directors, the manager PIN and the Admin Team: everything
#  - Team Leads: everything but the manager-only fields
#  - Team Members and Trainers: waste, zone resets and Food Safety, the
#    Prep Board, and the history the page keeps
#  - a shared store device: waste, zone resets and the Prep Board
#  - nobody signed in: nothing
# And whoever is signed in, sign-in required or not, is who the hub writes
# on what they did: every "by" (initials before) on a new or changed record
# is stamped from the session, so a save can't sign as someone else.
MEMBER_SECTIONS = {'waste', 'ops', 'prep', 'prepLive', 'prepTimes', 'history', 'misc'}
DEVICE_KEYS = set(STATE_SECTIONS['waste']) | {'zoneChecklistState', 'zoneChecklistHistory', 'prepMade', 'prepTimes', 'prepTimers'}
IDENTITY_FIELDS = ('by', 'initials', 'who', 'flaggedBy', 'noteBy', 'resolvedBy', 'removedBy', 'countedBy')

# Set Ups' positions and its roster are a Team Lead's, a director's or the
# admin team's to change, with the sign-in switch on or off (Tim, Oct 25 2026:
# devices nobody signed in on, Team Members and Trainers could still move
# people). Breaks stay with the switch's rules.
LEAD_ONLY_KEYS = set(STATE_SECTIONS['rosters']) | (set(STATE_SECTIONS['setups']) - {'breakCountdowns', 'completedBreaks'})

def _signed_in_by_name():
    # PEA Scores (Tim, Dec 2 2026): every team member signed in, not a
    # signed-out device.
    if session.get('manager'):
        return True
    user = session.get('user') if isinstance(session.get('user'), dict) else {}
    return bool(user.get('name'))

def _trainer_or_up():
    # The store's PEAs (/api/pea/board: Levelset's board and Insights):
    # Trainers and up (Tim, Dec 13 2026: "restrict this information for
    # trainer and above"). sign-in.js siTrainerOrUp says the same.
    if session.get('manager'):
        return True
    user = session.get('user') if isinstance(session.get('user'), dict) else {}
    return bool(user.get('name')) and user.get('role') in ('trainer', 'lead', 'admin', 'director')

def _lead_or_up():
    if session.get('manager'):
        return True
    user = session.get('user') if isinstance(session.get('user'), dict) else {}
    return user.get('role') == 'lead'

def _may_change(key):
    if session.get('manager'):
        return True
    role = (session.get('user') or {}).get('role') if isinstance(session.get('user'), dict) else None
    if role == 'lead':
        return True
    if role in ('member', 'trainer') and SECTION_OF_KEY.get(key, 'misc') in MEMBER_SECTIONS:
        return True
    return bool(session.get('device')) and key in DEVICE_KEYS

def _stamp(new, old, who, depth=0):
    """new with every identity field that isn't old's own stamped as who."""
    if depth > 8:
        return new
    if isinstance(new, dict):
        out = {}
        for k, v in new.items():
            if k in IDENTITY_FIELDS and isinstance(v, str):
                out[k] = v if isinstance(old, dict) and old.get(k) == v else who
            else:
                out[k] = _stamp(v, old.get(k) if isinstance(old, dict) else None, who, depth + 1)
        return out
    if isinstance(new, list):
        kept = {canon(x) for x in old} if isinstance(old, list) else set()
        return [x if canon(x) in kept else _stamp(x, None, who, depth + 1) for x in new]
    return new

def _at_path(data, path):
    for k in path:
        if not isinstance(data, dict):
            return None
        data = data.get(k)
    return data

def _waste_logged_by(current, entry):
    """Who logged this waste entry, as saved: by the entry itself, or by the
    record of it being taken off (`wasteRemoved`). None when neither says."""
    if not isinstance(entry, dict) or not entry.get('id'):
        return None
    for key, ident, name in (('entries', 'id', 'who'), ('wasteRemoved', 'eid', 'from')):
        for r in current.get(key) or []:
            if isinstance(r, dict) and r.get(ident) == entry['id']:
                return r.get(name)
    return None

def _stamp_ops(ops, current, who):
    """ops with who written on what they add or change. Waste put back stays
    signed by whoever logged it."""
    out = []
    for op in ops:
        op = dict(op)
        old = _at_path(current, op['p'])
        if op['o'] == 'set':
            if op['p'][-1] in IDENTITY_FIELDS and isinstance(op['v'], str):
                op['v'] = who                      # a "by" changed on its own
            else:
                op['v'] = _stamp(op['v'], old, who)
            if op['p'][0] == 'prepMade' and isinstance(op['v'], dict) and 'i' in op['v']:
                op['v'] = dict(op['v'], i=who)     # the Prep Board's made counts sign as i
        elif op['o'] == 'arr' and op.get('add'):
            olds = old if isinstance(old, list) else []
            def was(v):
                ident = _identity(v)
                return next((x for x in olds if ident is not None and _identity(x) == ident), None)
            def before(a):
                if a.get('rep'):
                    return was(a['v'])
                return {'who': _waste_logged_by(current, a['v'])} if op['p'] == ['entries'] else None
            op['add'] = [dict(a, v=_stamp(a['v'], before(a), who)) for a in op['add']]
        out.append(op)
    return out

@app.route('/api/state/patch', methods=['POST'])
def state_patch():
    """Apply each section's changes to the latest saved data. A section comes
    back whole only when someone else changed it since the page's version."""
    if (request.content_length or 0) > MAX_STATE_BYTES:
        return jsonify({'error': 'Save is too large'}), 413
    patches = (request.get_json(silent=True) or {}).get('patches')
    if not isinstance(patches, dict) or not patches:
        return jsonify({'error': 'No changes to save'}), 400
    for name, patch in patches.items():
        if name not in STATE_SECTIONS or not isinstance(patch, dict):
            return jsonify({'error': f'Unknown section: {name}'}), 400
        try:
            check_ops(patch.get('ops'))
        except PatchError as e:
            return jsonify({'error': str(e)}), 400
    # A page running older code still files moved keys under their old
    # section: send those changes to the new one, as additions only.
    for key, (old_name, new_name) in MOVED_KEYS.items():
        old_patch = patches.get(old_name)
        moved = [op for op in (old_patch or {}).get('ops', []) if op['p'][0] == key]
        if not moved:
            continue
        old_patch['ops'] = [op for op in old_patch['ops'] if op['p'][0] != key]
        reduced = [op for op in _append_only_ops(moved) if op['p'][0] == key and op['o'] == 'arr']
        if reduced:
            target = patches.setdefault(new_name, {'ver': None, 'ops': []})
            target['ops'] = target.get('ops', []) + reduced
        if not old_patch['ops']:
            del patches[old_name]
    if not patches:
        return jsonify({'success': True, **_state_reply([])})
    for name, patch in patches.items():
        # A key belongs to one section only: a known key filed under another
        # section is a bug in the page, and the save is refused so it shows.
        # A key no section lists at all (a retired setting) never refuses a
        # save: removing it is cleanup (a page drops what it doesn't know, so
        # its first save of that section removes it), and setting it (a page
        # on old code) is dropped, so the rest of the save still goes
        # through. Refusing the whole save over a retired key took Set Ups
        # out on every device for a day (Oct 2026).
        retired = lambda op: op['p'][0] not in SECTION_OF_KEY
        stray = sorted({op['p'][0] for op in patch['ops'] if not retired(op) and SECTION_OF_KEY[op['p'][0]] != name})
        if stray:
            return jsonify({'error': f'Keys in the wrong section: {", ".join(stray)}'}), 400
        dropped_ops = [op for op in patch['ops'] if retired(op) and not (op['o'] == 'del' and len(op['p']) == 1)]
        if dropped_ops:
            print('[STATE PATCH] dropped changes to retired keys: ' + ', '.join(sorted({op['p'][0] for op in dropped_ops})))
            patch['ops'] = [op for op in patch['ops'] if op not in dropped_ops]

    require, who = _require_sign_in(), _who_name()
    try:
        _ensure_cache(migrate=True)
        with _state_lock:
            ignored, returned, lead_touched = set(), [], False
            for name, patch in patches.items():
                ops = patch['ops']
                entry = _cache.get(name) or {'data': {}, 'ver': None}
                if not session.get('manager'):
                    ops = _append_only_ops(ops)
                dropped = [] if session.get('manager') else [op for op in ops if op['p'][0] in MANAGER_ONLY_KEYS]
                if dropped:
                    # Manager-only fields need a manager session. The rest of
                    # the save goes ahead, and the page gets the section back
                    # so it drops the change it couldn't make.
                    ignored.update(op['p'][0] for op in dropped)
                    ops = [op for op in ops if op['p'][0] not in MANAGER_ONLY_KEYS]
                if name == 'setups':
                    ops, lead_dropped = _lead_captain_ops(ops, entry['data'])
                    dropped = dropped or lead_dropped
                    lead_touched = lead_touched or lead_dropped
                if not _lead_or_up():
                    allowed = [op for op in ops if op['p'][0] not in LEAD_ONLY_KEYS]
                    if len(allowed) != len(ops):
                        dropped, ops = True, allowed
                if require:
                    allowed = [op for op in ops if _may_change(op['p'][0])]
                    if len(allowed) != len(ops):
                        dropped, ops = True, allowed
                if any(inside_whole_key(op) for op in ops):
                    # A page on older code merging PEA rows item by item:
                    # dropped (it scrambles whose rating is whose), and the
                    # page gets the section back.
                    print('[STATE PATCH] dropped partial changes to ' + ', '.join(sorted({op['p'][0] for op in ops if inside_whole_key(op)})))
                    dropped, ops = True, [op for op in ops if not inside_whole_key(op)]
                # A whole PEA copy keeps the ratings another device saved
                # since this page last heard (state_patch.keep_others_pea).
                ops, kept = keep_others_pea(ops, entry['data'])
                if kept:
                    dropped = True
                if who:
                    ops = _stamp_ops(ops, entry['data'], who)
                if dropped or patch.get('ver') != entry['ver']:
                    returned.append(name)
                new = apply_ops(entry['data'], ops)
                if canon(new) != canon(entry['data']):
                    if len(_dumps(new).encode('utf-8')) > MAX_STATE_BYTES:
                        return jsonify({'error': f'Section {name} would be too large'}), 413
                    if _write_section(name, new, ops) and name not in returned:
                        returned.append(name)   # it holds another server's saves too
            if 'rosters' in patches or 'manager' in patches or lead_touched:
                _leads_if_due(now=True)              # someone came off the schedule, or a new one is in
            print('[STATE PATCH] ' + ', '.join(f"{n}:{len(p['ops'])}" for n, p in patches.items()))
            reply = _state_reply(returned)
            reply['success'] = True
            if ignored:
                reply['managerFieldsIgnored'] = sorted(ignored)
            return jsonify(reply)
    except Exception as e:
        print(f"[STATE PATCH ERROR] {e}")
        return jsonify({'error': 'Save failed'}), 500

@app.route('/api/safe-counts/today', methods=['GET'])
def safe_counts_today():
    """One day's safe counts for any device, so a leader on shift can check
    the opening count before doing the transition one. The full log stays
    manager-only (TIM-48): only today (by the store's calendar, give or take
    a day for time zones) can be asked for."""
    # Team Members and Trainers don't see the Safe Count (Tim, Oct 20 2026),
    # nor does a device nobody signed in on (Tim, Oct 21 2026).
    role = (session.get('user') or {}).get('role')
    if not session.get('manager') and (not role or role in ('member', 'trainer')):
        return jsonify({'error': 'The Safe Count is for leaders. Sign in with your clock-in PIN.'}), 403
    try:
        day = date.fromisoformat(request.args.get('date', ''))
    except ValueError:
        return jsonify({'error': 'date must be YYYY-MM-DD'}), 400
    if abs((day - date.today()).days) > 1:
        return jsonify({'error': 'Only today\'s counts are available'}), 403
    try:
        sections = _read_sections() or {}
    except Exception as e:
        print(f"[SAFE TODAY ERROR] {e}")
        return jsonify({'error': 'Could not read safe counts'}), 500
    counts = (sections.get('safe') or {}).get('safeCounts') or []
    return jsonify({'counts': [c for c in counts if isinstance(c, dict) and c.get('date') == day.isoformat()]})

# The last week of safe counts for a Team Lead (Tim, Oct 20 2026: leaders
# should see recent submissions, not the ordering). A director's page has
# the whole log already; everyone else still sees today's only.
SAFE_LEAD_DAYS = 7

@app.route('/api/safe-counts/recent', methods=['GET'])
def safe_counts_recent():
    user = session.get('user') or {}
    if not session.get('manager') and user.get('role') != 'lead':
        return jsonify({'error': 'Team Leads and directors only.'}), 403
    try:
        sections = _read_sections() or {}
    except Exception as e:
        print(f"[SAFE RECENT ERROR] {e}")
        return jsonify({'error': 'Could not read safe counts'}), 500
    since = (datetime.now(levelset_sync.STORE_TZ).date() - timedelta(days=SAFE_LEAD_DAYS - 1)).isoformat()
    counts = (sections.get('safe') or {}).get('safeCounts') or []
    resp = jsonify({'days': SAFE_LEAD_DAYS, 'counts': [c for c in counts if isinstance(c, dict) and str(c.get('date') or '') >= since],
                    'order': _safe_order_latest(sections)})
    resp.headers['Cache-Control'] = 'no-store'
    return resp

# The change order on its way (Tim, Oct 23 2026: what was most recently
# ordered and when it's expected). Directors place it on the change order
# card (safe-order.js, the private safeOrders section); a Team Lead sees the
# latest one with the counts above, and either can mark it arrived. Never
# sent to a device nobody signed in on: it says when cash is coming.
def _safe_order_latest(sections):
    orders = (sections.get('safeOrders') or {}).get('safeOrders') or []
    orders = [o for o in orders if isinstance(o, dict) and o.get('placedAt')]
    if not orders:
        return None
    o = max(orders, key=lambda x: str(x.get('placedAt')))
    return {k: o.get(k) for k in SAFE_ORDER_SHOWN if k in o}

SAFE_ORDER_SHOWN = ('id', 'placedAt', 'by', 'lines', 'total', 'expected', 'note', 'status', 'receivedAt', 'receivedBy',
                    'receivedLines', 'receivedTotal', 'receivedNote')
# The bills and coin rolls an order can hold (safe-order.js SO_ITEMS).
SAFE_ORDER_ITEMS = ('1', '5', '10', '20', '50', '100', 'Nickels', 'Dimes', 'Quarters')
SAFE_ORDER_MAX = 100000

@app.route('/api/safe-orders/received', methods=['POST'])
def safe_order_received():
    user = session.get('user') or {}
    if not session.get('manager') and user.get('role') != 'lead':
        return jsonify({'error': 'Team Leads and directors only.'}), 403
    body = request.get_json(silent=True) or {}
    order_id = str(body.get('id') or '')
    # What came, when it isn't what was ordered (Tim, Oct 30 2026): dollars
    # per bill and coin, and a note. Left out, it all came.
    got = body.get('lines')
    if got is not None:
        if not isinstance(got, dict) or any(k not in SAFE_ORDER_ITEMS for k in got):
            return jsonify({'error': 'Those amounts don’t look right. Reload and try again.'}), 400
        try:
            got = {k: round(float(v), 2) for k, v in got.items() if v not in (None, '')}
        except (TypeError, ValueError):
            return jsonify({'error': 'Amounts in dollars, please.'}), 400
        if any(v < 0 or v > SAFE_ORDER_MAX for v in got.values()):
            return jsonify({'error': 'Amounts in dollars, please.'}), 400
        got = {k: v for k, v in got.items() if v > 0}
    note = str(body.get('note') or '').strip()[:140]
    try:
        _ensure_cache()        # just after a restart, the first thing a phone does may be this
    except Exception as e:
        print(f'[SAFE ORDER] not read: {type(e).__name__}')
        return jsonify({'error': 'Couldn’t reach the server. Try again in a moment.'}), 503
    with _state_lock:
        entry = _cache.get('safeOrders')
        data = dict(entry['data']) if entry and isinstance(entry.get('data'), dict) else {}
        orders = [dict(o) for o in (data.get('safeOrders') or []) if isinstance(o, dict)]
        hit = next((o for o in orders if o.get('id') == order_id), None)
        if not hit:
            return jsonify({'error': 'That order is no longer on file.'}), 404
        if hit.get('status') != 'received':
            hit.update({'status': 'received', 'receivedAt': int(time.time() * 1000),
                        'receivedBy': str(user.get('name') or ('Director' if session.get('manager') else ''))[:80]})
            if got is not None:
                hit.update({'receivedLines': got, 'receivedTotal': round(sum(got.values()), 2)})
            if note:
                hit['receivedNote'] = note
            _write_section('safeOrders', dict(data, safeOrders=orders))
    return jsonify({'success': True, 'order': {k: hit.get(k) for k in ('id', 'status', 'receivedAt', 'receivedBy', 'receivedLines', 'receivedTotal', 'receivedNote') if k in hit}})

# Waste by day, for the team's waste scoreboard (Tim, Oct 18 2026). A team
# device is sent two days of waste entries (WASTE_TEAM_WINDOW_MS), so its
# trend cards read these totals instead: each day's cost, FOH and BOH, over
# the kept log. Totals only, no items or names; from memory.
WASTE_DAYS_KEPT = 90

def _waste_day_of(entry):
    day = entry.get('day')
    if isinstance(day, str) and len(day) == 10:
        return day
    ts = entry.get('ts')
    if not isinstance(ts, (int, float)):
        return None
    return datetime.fromtimestamp(ts / 1000, levelset_sync.STORE_TZ).date().isoformat()

@app.route('/api/waste/days', methods=['GET'])
def waste_days():
    try:
        sections = _read_sections() or {}
    except Exception as e:
        print(f"[WASTE DAYS ERROR] {e}")
        return jsonify({'error': 'Could not read the waste log'}), 500
    cutoff = (datetime.now(levelset_sync.STORE_TZ).date() - timedelta(days=WASTE_DAYS_KEPT)).isoformat()
    days = {}
    for e in (sections.get('waste') or {}).get('entries') or []:
        if not isinstance(e, dict):
            continue
        day = _waste_day_of(e)
        if not day or day < cutoff:
            continue
        cost = e.get('cost')
        if not isinstance(cost, (int, float)):
            continue
        d = days.setdefault(day, {'total': 0.0, 'foh': 0.0, 'boh': 0.0, 'entries': 0})
        d['total'] = round(d['total'] + cost, 2)
        side = 'boh' if e.get('section') == 'boh' else 'foh'
        d[side] = round(d[side] + cost, 2)
        d['entries'] += 1
    return jsonify({'days': days, 'kept': WASTE_DAYS_KEPT})

# Waste by item, side and time of day, for the scoreboard's Waste by period
# card (waste-period.js; Tim, Dec 3 2026: "specify the day, week, month,
# trends, different views"). A team device holds only two days of entries,
# so it reads the kept log here, cut down: one row per day, side, item and
# quarter hour of the day (store time), with its quantity and cost. No
# initials, no ids, no times finer than the quarter hour. From memory.
def _waste_rows(entries, cutoff):
    rows = {}
    for e in entries or []:
        if not isinstance(e, dict):
            continue
        day = _waste_day_of(e)
        cost, ts = e.get('cost'), e.get('ts')
        if not day or day < cutoff or not isinstance(cost, (int, float)) or not isinstance(ts, (int, float)):
            continue
        t = datetime.fromtimestamp(ts / 1000, levelset_sync.STORE_TZ)
        quarter = (t.hour * 60 + t.minute) // 15
        side = 'boh' if e.get('section') == 'boh' else 'foh'
        prod = str(e.get('prodId') or '')[:60]
        name = str(e.get('name') or '')[:80]
        key = (day, side, prod, name, quarter)
        r = rows.get(key)
        if r is None:
            r = rows[key] = [day, side, prod, name, str(e.get('unit') or '')[:12], 0, 0.0, quarter]
        qty = e.get('qty')
        r[5] += qty if isinstance(qty, (int, float)) else 0
        r[6] = round(r[6] + cost, 2)
    return sorted(rows.values(), key=lambda r: (r[0], r[7], r[1], r[3]))

@app.route('/api/waste/rows', methods=['GET'])
def waste_rows():
    try:
        sections = _read_sections() or {}
    except Exception as e:
        print(f"[WASTE ROWS ERROR] {e}")
        return jsonify({'error': 'Could not read the waste log'}), 500
    cutoff = (datetime.now(levelset_sync.STORE_TZ).date() - timedelta(days=WASTE_DAYS_KEPT)).isoformat()
    return jsonify({'rows': _waste_rows((sections.get('waste') or {}).get('entries'), cutoff), 'kept': WASTE_DAYS_KEPT, 'from': cutoff})

# ===== SET UP FEED (read-only, for the daily briefing) =====
# A day's set up for an outside reader that can't sign in: each daypart, its
# Lead Captain, and who is in which position, by the names Set Ups shows. It
# is off unless SETUP_FEED_TOKEN (a long random secret, 32+ characters) is set
# in Render's environment; until then, and for a wrong token, the route
# answers like any unknown address. Changing the variable cuts off the old
# link. Served from the server's memory: no database read on a normal day.
# ?date=today|tomorrow|YYYY-MM-DD (default tomorrow, store time), &format=text
# for plain text. The token can come as ?token= or "Authorization: Bearer".
SETUP_FEED_MIN_TOKEN = 32
SETUP_FEED_MAX_FAILURES = 10          # wrong tokens per address ...
SETUP_FEED_WINDOW_SECONDS = 600       # ... per ten minutes
_setup_feed_failures = defaultdict(list)
_setup_feed_layout = None

def _feed_given_token():
    given = request.args.get('token', '')
    auth = request.headers.get('Authorization', '')
    if not given and auth.startswith('Bearer '):
        given = auth[7:].strip()
    return given

def _feed_token_matches(env_name):
    expected = os.environ.get(env_name, '')
    if len(expected) < SETUP_FEED_MIN_TOKEN:
        return False
    return hmac.compare_digest(_feed_given_token().encode('utf-8'), expected.encode('utf-8'))

def _setup_feed_token_ok():
    return _feed_token_matches('SETUP_FEED_TOKEN')

def _feed_throttled(ip):
    now = time.time()
    _setup_feed_failures[ip] = [t for t in _setup_feed_failures[ip] if now - t < SETUP_FEED_WINDOW_SECONDS]
    return len(_setup_feed_failures[ip]) >= SETUP_FEED_MAX_FAILURES

def _feed_layout():
    global _setup_feed_layout
    if _setup_feed_layout is None:
        _setup_feed_layout = setup_feed.load_layout()
    return _setup_feed_layout

@app.route('/api/setup-feed', methods=['GET'])
def setup_feed_route():
    ip = _client_ip()
    if _feed_throttled(ip):
        return jsonify({'error': 'Too many attempts. Try again later.'}), 429
    if not _setup_feed_token_ok():
        if os.environ.get('SETUP_FEED_TOKEN'):
            _setup_feed_failures[ip].append(time.time())
        return jsonify({'error': 'Endpoint not found'}), 404
    day = setup_feed.parse_day(request.args.get('date'))
    if day is None:
        return jsonify({'error': 'date must be today, tomorrow or YYYY-MM-DD'}), 400
    try:
        sections = _read_sections() or {}
        feed = setup_feed.build_feed(sections, day, _feed_layout())
    except Exception as e:
        print(f"[SETUP FEED ERROR] {e}")
        return jsonify({'error': 'Could not read the set up'}), 500
    if request.args.get('format') == 'text':
        response = app.response_class(setup_feed.feed_text(feed), mimetype='text/plain')
    else:
        response = jsonify(feed)
    response.headers['Cache-Control'] = 'no-store'
    return response

# ===== DAILY BRIEFING FEED (read-only) =====
# Ready-to-read summaries for the daily briefing (briefing_feed.py): set up,
# sales, projections, guest scores, waste, and people (names: the roster and
# recent PEA ratings). Off unless BRIEFING_TOPICS lists the topics it may
# serve (comma-separated); a topic not listed stays off for every token.
# Two tokens: SETUP_FEED_TOKEN unlocks the store topics; BRIEFING_PEOPLE_TOKEN
# (also 32+ characters, different) unlocks those plus people. Same "not
# found" and guess limit as the set up feed.
# ?date=today|tomorrow|YYYY-MM-DD (default today, store time),
# &topics=sales,waste (default: every topic the token may read), &format=text.
@app.route('/api/briefing', methods=['GET'])
def briefing_route():
    ip = _client_ip()
    if _feed_throttled(ip):
        return jsonify({'error': 'Too many attempts. Try again later.'}), 429
    allowed = [t.strip() for t in os.environ.get('BRIEFING_TOPICS', '').split(',') if t.strip() in briefing_feed.TOPICS]
    # The people token only counts when it differs from the store one, so the
    # store link can never unlock names by accident.
    people_ok = (os.environ.get('BRIEFING_PEOPLE_TOKEN', '') != os.environ.get('SETUP_FEED_TOKEN', '')
                 and _feed_token_matches('BRIEFING_PEOPLE_TOKEN'))
    if people_ok:
        granted = [t for t in briefing_feed.TOPICS if t in allowed]
    elif _feed_token_matches('SETUP_FEED_TOKEN'):
        granted = [t for t in briefing_feed.STORE_TOPICS if t in allowed]
    else:
        if os.environ.get('SETUP_FEED_TOKEN') or os.environ.get('BRIEFING_PEOPLE_TOKEN'):
            _setup_feed_failures[ip].append(time.time())
        return jsonify({'error': 'Endpoint not found'}), 404
    if not granted:
        return jsonify({'error': 'Endpoint not found'}), 404
    day = setup_feed.parse_day(request.args.get('date') or 'today')
    if day is None:
        return jsonify({'error': 'date must be today, tomorrow or YYYY-MM-DD'}), 400
    asked = [t.strip() for t in request.args.get('topics', '').split(',') if t.strip()]
    topics = [t for t in granted if not asked or t in asked]
    try:
        sections = _read_sections() or {}
        brief = briefing_feed.build(sections, day, topics, _feed_layout())
    except Exception as e:
        print(f"[BRIEFING FEED ERROR] {e}")
        return jsonify({'error': 'Could not build the briefing'}), 500
    brief['topics'] = topics
    if request.args.get('format') == 'text':
        response = app.response_class(briefing_feed.text(brief), mimetype='text/plain')
    else:
        response = jsonify(brief)
    response.headers['Cache-Control'] = 'no-store'
    return response

# What the one-time backup (appState, kept when saving moved to sections)
# can put back: data that came in through uploads.
BACKUP_RESTORABLE = ('cemEntries', 'prepSoldEntries', 'productivityProfiles', 'peaRatings', 'dataUploadLog')

# The September copy never changes (nothing writes appState but the old
# proxy, which forgets this), so it is read once a start, not on every visit
# to Uploads: 7 MB of database downloads a day (Health, Dec 13 2026).
_legacy_copy = {}

def _legacy_backup():
    if 'data' not in _legacy_copy:
        _legacy_copy['data'] = _parse_section(db.reference(APP_STATE_PATH).get())
    return _legacy_copy['data']

@app.route('/api/state/backup', methods=['POST'])
def state_backup():
    """The upload data held in the pre-split backup, so Manage can offer to
    restore anything that has since gone missing. Managers only."""
    if not session.get('manager'):
        return jsonify({'error': 'Manager sign-in required'}), 403
    try:
        legacy = _legacy_backup()
    except Exception as e:
        print(f"[STATE BACKUP ERROR] {e}")
        return jsonify({'error': 'Could not read the backup'}), 500
    if not legacy:
        return jsonify({'exists': False, 'data': {}})
    return jsonify({'exists': True, 'data': {k: legacy[k] for k in BACKUP_RESTORABLE if k in legacy}})

@app.route('/api/state/export', methods=['POST'])
def state_export():
    """The full backup: every saved section, read fresh from Firebase (so it
    has what other devices saved a moment ago and the sections a page only
    loads for managers), as one JSON file to keep. Managers only. The
    manager PIN hash lives outside state/ and is never in it."""
    if not session.get('manager'):
        return jsonify({'error': 'Manager sign-in required'}), 403
    try:
        if not _refresh_cache():
            return jsonify({'error': 'Nothing has been saved yet'}), 404
        with _state_lock:
            sections = {name: _cache[name]['data'] for name in STATE_SECTIONS}
    except Exception as e:
        print(f"[STATE EXPORT ERROR] {e}")
        return jsonify({'error': 'Could not read the saved data'}), 500
    day = setup_feed.store_today().isoformat()   # the store's date (Central)
    body = _dumps({
        'app': 'BudaOpsHub', 'kind': 'full-backup', 'version': 1,
        'exportedAt': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'build': BUILD, 'sections': sections,
    })
    response = app.response_class(body, mimetype='application/json')
    response.headers['Content-Disposition'] = f'attachment; filename="budaopshub-full-backup-{day}.json"'
    response.headers['Cache-Control'] = 'no-store'
    return response

@app.route('/api/state/save', methods=['POST'])
def state_save():
    if _require_sign_in() and not session.get('manager'):
        return jsonify({'error': 'Sign in to save. Reload the page.'}), 403   # an old page (TIM-90)
    data = request.get_json(silent=True) or {}
    incoming = data.get('sections')
    if not isinstance(incoming, dict) or not incoming:
        return jsonify({'error': 'No sections to save'}), 400
    if not _lead_or_up() and ({'setups', 'rosters'} & set(incoming)):
        return jsonify({'error': 'Team Leads change Set Ups. Sign in and reload the page.'}), 403
    total = 0
    parsed = {}
    for name, value in incoming.items():
        if name not in STATE_SECTIONS:
            return jsonify({'error': f'Unknown section: {name}'}), 400
        if not isinstance(value, str):
            return jsonify({'error': 'Each section must be a JSON string'}), 400
        total += len(value.encode('utf-8'))
        try:
            section = json.loads(value)
        except (TypeError, ValueError):
            return jsonify({'error': f'Section {name} is not valid JSON'}), 400
        if not isinstance(section, dict):
            return jsonify({'error': f'Section {name} must be an object'}), 400
        # A moved key arriving under its old section goes to its new one.
        for key, (old_name, new_name) in MOVED_KEYS.items():
            if name == old_name and key in section:
                parsed.setdefault(new_name, {})[key] = section.pop(key)
        # A key belongs to one section only — no smuggling manager fields
        # into a section the gate doesn't check.
        stray = [k for k in section if SECTION_OF_KEY.get(k, 'misc') != name]
        if stray:
            return jsonify({'error': f'Keys in the wrong section: {", ".join(sorted(stray))}'}), 400
        parsed[name] = section
    if total > MAX_STATE_BYTES:
        return jsonify({'error': 'Save is too large'}), 413

    try:
        ignored_all = []
        # Only pages running code from before change-based saves use this
        # route. Their copy can be days old, so they may add to the saved
        # data but never remove or overwrite it (union_merge).
        stored = _read_sections()
        for name, section in parsed.items():
            old = (stored or {}).get(name)
            section, ignored = _gate_section(name, section, old)
            ignored_all += ignored
            if old is not None:
                section = union_merge(old, section)
            _write_section(name, section)
        print(f"[STATE SAVE] {', '.join(parsed)}")
        if ignored_all:
            return jsonify({'success': True, 'managerFieldsIgnored': sorted(ignored_all)})
        return jsonify({'success': True})
    except Exception as e:
        print(f"[STATE SAVE ERROR] {e}")
        return jsonify({'error': 'Save failed'}), 500

# ===== FIREBASE PROXY ROUTES =====
# Only the app-state blob, and only read and write (see APP_STATE_PATH). There
# are no update/delete routes: the page never used them, and open ones let
# anyone change or wipe any path.

@app.route('/api/firebase/read', methods=['POST'])
def firebase_read():
    # The old single-blob copy holds everything, private data included.
    if not session.get('manager'):
        return jsonify({'error': 'Manager sign-in required'}), 403
    path, error = _state_path_or_error(request.get_json(silent=True))
    if error:
        return error
    try:
        return jsonify(db.reference(path).get())
    except Exception as e:
        print(f"[FIREBASE READ ERROR] Path: {path}, {e}")
        return jsonify({'error': 'Read failed'}), 500

@app.route('/api/firebase/write', methods=['POST'])
def firebase_write():
    if _require_sign_in() and not session.get('manager'):
        return jsonify({'error': 'Sign in to save. Reload the page.'}), 403   # an old page (TIM-90)
    data = request.get_json(silent=True) or {}
    path, error = _state_path_or_error(data)
    if error:
        return error
    if not _lead_or_up() and str(path).strip('/').split('/')[-1] in ('setups', 'rosters'):
        return jsonify({'error': 'Team Leads change Set Ups. Sign in and reload the page.'}), 403
    value = data.get('value')

    # The app state is saved as one JSON string holding an object.
    if not isinstance(value, str):
        return jsonify({'error': 'App state must be a JSON string'}), 400
    if len(value.encode('utf-8')) > MAX_STATE_BYTES:
        return jsonify({'error': 'App state is too large'}), 413
    try:
        new_state = json.loads(value)
    except (TypeError, ValueError):
        return jsonify({'error': 'App state is not valid JSON'}), 400
    if not isinstance(new_state, dict):
        return jsonify({'error': 'App state must be an object'}), 400

    try:
        # Manager-field gate. A non-manager save whose manager-only fields
        # differ from what's stored keeps the STORED values for those fields
        # and saves everything else. (It used to reject the whole write, so
        # any drift in those fields — e.g. a deploy that changes the default
        # product list — silently dropped every team member's waste entries,
        # CEM uploads, etc.)
        ignored_fields = []
        # After the split, the current data lives in the sections: compare
        # against those (the old blob is a stale backup by then).
        stored_sections = _read_sections()
        old_state = None
        if stored_sections is not None:
            old_state = {}
            for section in stored_sections.values():
                old_state.update(section)
        else:
            raw_old = db.reference(path).get()
            if isinstance(raw_old, str):
                try:
                    old_state = json.loads(raw_old)
                except (TypeError, ValueError):
                    pass
            if not isinstance(old_state, dict):
                old_state = None

        # If there's no prior state at all, this is first-ever bootstrap —
        # let it through rather than locking out an empty Firebase project.
        if old_state is not None and not session.get('manager'):
            ignored_fields = _changed_manager_fields(old_state, new_state)
            if ignored_fields:
                new_state = _keep_stored_manager_fields(old_state, new_state)
                value = json.dumps(new_state)

        # A page still running the old code (opened before the split) keeps
        # saving the whole blob here. File it into the sections — only the
        # ones that differ — so its changes aren't lost.
        if stored_sections is not None:
            for name, section in _split_state(new_state).items():
                # A days-old copy may add, never remove or overwrite.
                old = stored_sections.get(name)
                merged = union_merge(old, section) if old is not None else section
                if canon(merged) != canon(old):
                    _write_section(name, merged)
            print(f"[FIREBASE WRITE] Path: {path}, filed into sections (old page)")
            if ignored_fields:
                return jsonify({'success': True, 'managerFieldsIgnored': ignored_fields})
            return jsonify({'success': True})

        db.reference(path).set(value)
        _legacy_copy.clear()
        print(f"[FIREBASE WRITE] Path: {path}, OK")
        if ignored_fields:
            print(f"[FIREBASE WRITE] Kept stored manager-only fields (no manager session): {ignored_fields}")
            return jsonify({'success': True, 'managerFieldsIgnored': ignored_fields})
        return jsonify({'success': True})

    except Exception as e:
        print(f"[FIREBASE WRITE ERROR] Path: {path}, {e}")
        return jsonify({'error': 'Write failed'}), 500

# ===== HUB HEALTH (Tim, Oct 19 2026) =====
# Manage → Hub Health: is the hub doing its job? Counted here, with no names:
#  - saves: every save that landed, every one refused (by status), and the
#    retries (the page says which try a save is, X-Save-Attempt);
#  - visits: one note per page load from each phone (hub-health.js): how long
#    until the page was usable, home-screen app or browser, the signed-in
#    role (never the name), and which tabs it opened.
# Counts gather in memory and are added to the day's record in Firebase
# (HEALTH_PATH/<date>, outside the saved state; no page syncs it) every half
# hour and when the server stops, so a restart loses at most that much.
HEALTH_PATH = 'health'
HEALTH_DAYS_KEPT = 35
HEALTH_FLUSH_SECONDS = 30 * 60
HEALTH_READY_SAMPLES = 300           # load times kept per day
HEALTH_ROLES = ('none', 'member', 'trainer', 'lead', 'admin', 'director', 'manager')
HEALTH_VIEW_RE = re.compile(r'^[a-z]{2,20}$')
HEALTH_OPEN_SAMPLES = 100           # tab open times kept per tab per day
HEALTH_OPENS_PER_NOTE = 20
STARTED_AT = int(time.time() * 1000)
_health_lock = threading.Lock()
_health_pending = {}                 # {date: counts not yet in Firebase}
_health_flushed_at = time.time()
_health_flushing = False
_health_last_save = None             # ms, the last save that landed


def _health_today():
    return datetime.now(levelset_sync.STORE_TZ).date().isoformat()


def _health_add(into, delta):
    """Add one day's counts to another (numbers add, maps add per key, load
    times join and keep the latest HEALTH_READY_SAMPLES)."""
    for k, v in delta.items():
        if k == 'ready':
            into['ready'] = ((into.get('ready') or []) + list(v))[-HEALTH_READY_SAMPLES:]
        elif k == 'opens':
            sub = into.setdefault('opens', {})
            for view, times in v.items():
                sub[view] = ((sub.get(view) or []) + list(times))[-HEALTH_OPEN_SAMPLES:]
        elif k == 'lastSaveAt':
            into[k] = max(into.get(k) or 0, v or 0)
        elif isinstance(v, dict):
            sub = into.setdefault(k, {})
            for kk, n in v.items():
                sub[kk] = (sub.get(kk) or 0) + n
        else:
            into[k] = (into.get(k) or 0) + v
    return into


def _health_note(delta):
    global _health_flushing
    day = _health_today()
    with _health_lock:
        _health_add(_health_pending.setdefault(day, {}), delta)
        due = not _health_flushing and time.time() - _health_flushed_at >= HEALTH_FLUSH_SECONDS
        if due:
            _health_flushing = True
    if due:
        threading.Thread(target=_health_flush, daemon=True).start()


def _health_flush():
    """Add what's pending to each day's record in Firebase."""
    global _health_flushed_at, _health_flushing
    with _health_lock:
        pending = dict(_health_pending)
        _health_pending.clear()
        _health_flushed_at = time.time()
    try:
        for day, delta in pending.items():
            ref = db.reference(f'{HEALTH_PATH}/{day}')
            rec = ref.get()
            ref.set(_health_add(rec if isinstance(rec, dict) else {}, delta))
            old = (date.fromisoformat(day) - timedelta(days=HEALTH_DAYS_KEPT)).isoformat()
            db.reference(f'{HEALTH_PATH}/{old}').delete()
    except Exception as e:
        # Not written: put it back for the next try.
        print(f'[HEALTH] flush failed: {e}')
        with _health_lock:
            for day, delta in pending.items():
                _health_pending[day] = _health_add(delta, _health_pending.get(day, {}))
    finally:
        with _health_lock:
            _health_flushing = False


@app.after_request
def _health_count_saves(response):
    global _health_last_save
    if request.path == '/api/state/patch' and request.method == 'POST':
        try:
            attempt = int(request.headers.get('X-Save-Attempt') or 1)
        except ValueError:
            attempt = 1
        delta = {'retried': 1} if attempt > 1 else {}
        if response.status_code == 200:
            _health_last_save = int(time.time() * 1000)
            delta.update({'saves': 1, 'lastSaveAt': _health_last_save})
        else:
            delta['refused'] = {str(response.status_code): 1}
        _health_note(delta)
    return response


@app.route('/api/health/visit', methods=['POST'])
def health_visit():
    """One phone's note: {visit: 1, ready: ms, app: bool, role, views: {view: n}}.
    Anyone may send it; it carries no names and every field is bounded."""
    body = request.get_json(force=True, silent=True)
    if not isinstance(body, dict):
        return jsonify({'error': 'Send JSON'}), 400
    delta = {}
    if body.get('visit'):
        delta['visits'] = 1
        if body.get('app'):
            delta['app'] = 1
        role = body.get('role') if body.get('role') in HEALTH_ROLES else 'none'
        delta['roles'] = {role: 1}
        ready = body.get('ready')
        if isinstance(ready, (int, float)) and 0 < ready < 120000:
            delta['ready'] = [int(ready)]
    views = body.get('views')
    if isinstance(views, dict):
        clean = {k: min(int(n), 50) for k, n in list(views.items())[:30]
                 if isinstance(k, str) and HEALTH_VIEW_RE.match(k) and isinstance(n, int) and n > 0}
        if clean:
            delta['views'] = clean
    # How long each tab took from the tap to its content (ms), for Slowest tabs.
    opens = body.get('opens')
    if isinstance(opens, dict):
        clean = {}
        for k, times in list(opens.items())[:30]:
            if isinstance(k, str) and HEALTH_VIEW_RE.match(k) and isinstance(times, list):
                ok = [int(t) for t in times[:HEALTH_OPENS_PER_NOTE]
                      if isinstance(t, (int, float)) and not isinstance(t, bool) and 0 <= t < 60000]
                if ok:
                    clean[k] = ok
        if clean:
            delta['opens'] = clean
    if delta:
        _health_note(delta)
    return jsonify({'success': True})


# ===== STUCK PAGES (Tim, Dec 8 2026) =====
# Tim's iPad twice stopped taking taps while it still scrolled. A page that
# sees it happen (static/js/stuck-check.js) sends a note: what it saw, the
# page, the device, what was under the finger. No names. One record each
# under STUCK_PATH/<ms>-<rand>, kept STUCK_DAYS_KEPT days, read by Manage →
# Health. A phone sends six at most a load; the server takes STUCK_PER_HOUR
# from one address.
STUCK_PATH = 'healthStuck'
STUCK_DAYS_KEPT = 30
STUCK_PER_HOUR = 30
STUCK_KINDS = ('taps', 'notouch', 'stall', 'onscreen', 'error', 'partial', 'old')
_stuck_lock = threading.Lock()
_stuck_seen = {}                     # {ip: [times]} this hour
_stuck_cleaned = 0.0


def _stuck_clean(rec):
    """Bound every field of a note; None if it isn't one."""
    if not isinstance(rec, dict) or rec.get('kind') not in STUCK_KINDS:
        return None
    out = {'kind': rec['kind']}
    if rec.get('role') in HEALTH_ROLES:
        out['role'] = rec['role']
    for k, n in (('view', 80), ('device', 80), ('size', 60), ('build', 20), ('at', 200), ('top', 400), ('clock', 10)):
        v = rec.get(k)
        if isinstance(v, str) and v.strip():
            out[k] = v.strip()[:n]
    for k, hi in (('ms', 3600 * 1000), ('n', 1000), ('up', 7 * 86400), ('ago', 30 * 86400)):
        v = rec.get(k)
        if isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v <= hi:
            out[k] = int(v)
    errs = rec.get('errors')
    if isinstance(errs, list):
        errs = [e.strip()[:160] for e in errs[:3] if isinstance(e, str) and e.strip()]
        if errs:
            out['errors'] = errs
    return out


@app.route('/api/health/stuck', methods=['POST'])
def health_stuck():
    global _stuck_cleaned
    rec = _stuck_clean(request.get_json(force=True, silent=True))
    if not rec:
        return jsonify({'error': 'Send a note'}), 400
    now = time.time()
    ip = _client_ip()
    with _stuck_lock:
        seen = [t for t in _stuck_seen.get(ip, []) if now - t < 3600]
        if len(seen) >= STUCK_PER_HOUR:
            return jsonify({'success': True, 'kept': False})
        seen.append(now)
        _stuck_seen[ip] = seen
        clean_due = now - _stuck_cleaned > 86400
        if clean_due:
            _stuck_cleaned = now
            for k in [k for k, v in _stuck_seen.items() if not v or now - v[-1] > 3600]:
                _stuck_seen.pop(k, None)
    rec['ts'] = int(now * 1000)
    key = f"{rec['ts']}-{secrets.token_hex(3)}"
    try:
        db.reference(f'{STUCK_PATH}/{key}').set(rec)
        if clean_due:
            old = str(int((now - STUCK_DAYS_KEPT * 86400) * 1000))
            gone = db.reference(STUCK_PATH).order_by_key().end_at(old).get() or {}
            for k in list(gone)[:200]:
                db.reference(f'{STUCK_PATH}/{k}').delete()
    except Exception as e:
        print(f'[STUCK] not kept: {e}')
        return jsonify({'error': 'Not kept'}), 500
    print(f"[STUCK] {rec['kind']} on {rec.get('view', '?')} ({rec.get('device', '?')})")
    return jsonify({'success': True, 'kept': True})


@app.route('/api/health/stuck', methods=['GET'])
def health_stuck_read():
    """The last week's notes, newest first (Manage → Health, managers only)."""
    if not session.get('manager'):
        return jsonify({'error': 'Manager sign-in required'}), 403
    try:
        return jsonify({'stuck': _stuck_recent()})
    except Exception as e:
        print(f'[STUCK] read failed: {e}')
        return jsonify({'error': 'Could not read them'}), 500


def _stuck_recent(days=7):
    since = str(int((time.time() - days * 86400) * 1000))
    got = db.reference(STUCK_PATH).order_by_key().start_at(since).get() or {}
    rows = [v for v in got.values() if isinstance(v, dict)] if isinstance(got, dict) else []
    return sorted(rows, key=lambda r: r.get('ts') or 0, reverse=True)[:50]


def _health_week():
    """The last week, day by day (what Firebase has plus what's pending), and
    the deploy: its build, when it went live, the last save that landed.
    Manage → Health and the audit feed read the same answer."""
    today = date.fromisoformat(_health_today())
    week = [(today - timedelta(days=n)).isoformat() for n in range(7)]
    # The week in one read (days are keyed by date), not one per day:
    # seven trips to Firebase made Health slow to open (Tim, Oct 22 2026).
    got = db.reference(HEALTH_PATH).order_by_key().start_at(week[-1]).end_at(week[0]).get() or {}
    days = {day: got[day] if isinstance(got.get(day), dict) else {} for day in week}
    with _health_lock:
        for day, delta in _health_pending.items():
            if day in days:
                _health_add(days[day], json.loads(json.dumps(delta)))
    with _fb_meter['lock']:
        meter = {'fbDown': dict(_fb_meter['down']), 'fbCalls': dict(_fb_meter['calls']),
                 'webOut': dict(_fb_meter['out']), 'webCalls': dict(_fb_meter['outCalls'])}
    if (meter['fbDown'] or meter['webOut']) and today.isoformat() in days:
        _health_add(days[today.isoformat()], meter)   # since the last hourly note
    return {'build': BUILD, 'liveSince': STARTED_AT, 'lastSaveAt': _health_last_save,
            'today': today.isoformat(), 'days': days, 'now': int(time.time() * 1000)}


@app.route('/api/health', methods=['GET'])
def health_read():
    if not session.get('manager'):
        return jsonify({'error': 'Manager sign-in required'}), 403
    try:
        return jsonify(_health_week())
    except Exception as e:
        print(f'[HEALTH] read failed: {e}')
        return jsonify({'error': 'Could not read the counts'}), 500


# ===== AUDIT FEED (Tim, Dec 19 2026) =====
# A scheduled Claude audit reads Manage → Health without anyone signing in
# or downloading it ("a schedule of auditing the website. Without ... having
# to manually upload ... downloads from the website"). The same counts
# Health shows, as /api/health and /api/health/stuck send them: no names,
# nothing written, nothing else of the hub's. Off unless AUDIT_TOKEN (32+
# characters, its own, never the briefing's) is set on Render; until then,
# and for a wrong key, it answers like any unknown address, with the feeds'
# guess limit. Changing the variable cuts off the old key. The key comes as
# "Authorization: Bearer" (a Claude network secret) or ?token=.
@app.route('/api/audit', methods=['GET'])
def audit_feed():
    ip = _client_ip()
    if _feed_throttled(ip):
        return jsonify({'error': 'Too many attempts. Try again later.'}), 429
    taken = {os.environ.get('SETUP_FEED_TOKEN', ''), os.environ.get('BRIEFING_PEOPLE_TOKEN', '')}
    if os.environ.get('AUDIT_TOKEN', '') in taken or not _feed_token_matches('AUDIT_TOKEN'):
        if os.environ.get('AUDIT_TOKEN'):
            _setup_feed_failures[ip].append(time.time())
        return jsonify({'error': 'Endpoint not found'}), 404
    try:
        out = _health_week()
    except Exception as e:
        print(f'[AUDIT] health read failed: {e}')
        return jsonify({'error': 'Could not read the counts'}), 500
    try:
        out['stuck'] = _stuck_recent()
    except Exception as e:
        print(f'[AUDIT] stuck read failed: {e}')
        out['stuck'] = None
    # Today's Set Ups as one count (spots filled), so the audit still sees
    # they're intact once Require sign-in closes the state calls to it.
    try:
        today = datetime.now(levelset_sync.STORE_TZ).date().isoformat()
        pos = ((_read_sections() or {}).get('setups') or {}).get('posAssignments') or {}
        out['setUpsToday'] = {'day': today, 'spots': sum(1 for k, v in pos.items()
                                                         if v and str(k).split('||')[1:2] == [today])}
    except Exception as e:
        print(f'[AUDIT] set ups read failed: {e}')
        out['setUpsToday'] = None
    response = jsonify(out)
    response.headers['Cache-Control'] = 'no-store'
    return response


# ===== COMPRESSION =====
# Saved-data replies are JSON that shrinks ~5-10x zipped: less phone data and
# faster loads on a slow connection.

@app.after_request
def compress_state_replies(response):
    if ((request.path.startswith('/api/state/') or request.path == '/api/waste/rows') and response.status_code == 200
            and not response.direct_passthrough
            and 'gzip' in request.headers.get('Accept-Encoding', '').lower()
            and 'Content-Encoding' not in response.headers):
        body = response.get_data()
        if len(body) > 1400:
            response.set_data(gzip.compress(body, compresslevel=6))
            response.headers['Content-Encoding'] = 'gzip'
            response.headers['Content-Length'] = str(len(response.get_data()))
        response.headers['Vary'] = 'Accept-Encoding'
    return response

# ===== ERROR HANDLING =====

@app.errorhandler(404)
def not_found(e):
    return jsonify({'error': 'Endpoint not found'}), 404

@app.errorhandler(500)
def server_error(e):
    return jsonify({'error': 'Internal server error'}), 500

# ===== FORMS (forms_api.py; Tim, Oct 21 2026) =====
def _cert_set_level(name, level):
    """A Certification Review's approval (Tim, Dec 18 2026): set `name`'s
    level on Profiles the way Profiles' own Level does (team_extras
    LEVELS_PATH, the same key), or take it off with None. Returns the level
    that was set before, so taking the approval back puts it back."""
    import team_extras as _te
    r = db.reference(f'{_te.LEVELS_PATH}/{_profile_key(name)}')
    cur = r.get()
    was = cur.get('level') if isinstance(cur, dict) else None
    if level:
        me = _pass_me()
        who = (me or {}).get('name') or 'Director'
        r.set({'name': name, 'level': level, 'by': who, 'at': int(time.time()), 'from': 'certification'})
    else:
        r.delete()
    print(f'[FORMS] certification approved: level {level or "taken off"}')
    return was


def _cert_pay_starts(name, since):
    """When `name`'s certified pay starts: the latest pay entry marked
    Certified dated on or after the review (Profiles → HR file, directors
    enter it). The date only, for the Admin Team's message to them."""
    if not name:
        return ''
    dates = [str(e.get('effective') or '') for e in _pay_entries(name)
             if e.get('reason') == 'Certified' and str(e.get('effective') or '') >= (since or '')]
    return max(dates) if dates else ''


forms_api.register(app, _client_ip, set_level=_cert_set_level, pay_starts=_cert_pay_starts)

# ===== TASKS: THE PASS (Oct 28 2026) =====
# Delegation for the leadership team on the Tasks tab (pass_api.py; the
# screen is static/js/pass.js). Tickets are folded from events kept under
# pass/ in Firebase, one record per event. Who someone is comes from the
# session (ACCOUNTS): a clock-in PIN or a Google director by name, the shared
# manager PIN as "Director". Who can be handed work is the PIN list plus the
# Directors list, so a ticket only goes to someone who can sign in and see it.
import pass_api

def _pass_key(name):
    """A person's id on the Pass: the name as the hub matches names
    (_turnover_key), hashed so it's safe as a Firebase key whatever the name
    holds, and the same from a PIN, a Google account or the Directors list."""
    return hashlib.sha256(_turnover_key(name).encode()).hexdigest()[:20]

def _pass_me():
    user = session.get('user') if isinstance(session.get('user'), dict) else {}
    name = str(user.get('name') or '').strip()
    if name:
        return {'id': _pass_key(name), 'name': name, 'role': user.get('role') or 'member'}
    if session.get('manager'):
        return {'id': 'director', 'name': 'Director', 'role': 'manager'}   # the shared PINs carry no name
    return None

# View as (Tim, Dec 7 2026: "When i do View As i want it to be identical to
# what they would see"): Home's per-person reads take ?as=<name>&role=<role>
# from a sign-in that may view as (_may_view_as), and answer for that
# person. Reads only (GET): nothing is ever saved as someone else.
SEEN_ROLES = ('member', 'trainer', 'lead', 'admin')

def _seen_me():
    """The signed-in person, or the person Tim is viewing as: {id, name,
    role, seen: True}. The name must be on the team (the PIN list or the
    directors); the role is the one he picked, as the page draws it."""
    as_name = re.sub(r'\s+', ' ', str(request.args.get('as') or '')).strip()[:80]
    if request.method == 'GET' and as_name and _may_view_as():
        role = str(request.args.get('role') or '')
        key = _turnover_key(as_name)
        for x in _pass_people():
            if _turnover_key(x['name']) == key:
                if x['role'] == 'director' and not _view_as_within('director'):
                    return _pass_me()             # never above your own tier: the Admin Team doesn't look as a director
                return {'id': x['id'], 'name': x['name'], 'role': role if role in SEEN_ROLES else x['role'], 'seen': True}
        if role == 'admin':                       # the Admin Team's card keeps his own name
            return {'id': _pass_key(as_name), 'name': as_name, 'role': 'admin', 'seen': True}
        # On the schedule but not on the PIN list: still that person, by name.
        return {'id': _pass_key(as_name), 'name': as_name, 'role': role if role in SEEN_ROLES else 'member', 'seen': True}
    return _pass_me()

def _pass_people():
    seen, out = set(), []
    def add(name, role):
        key = _turnover_key(name)
        if name and key not in seen:
            seen.add(key)
            out.append({'id': _pass_key(name), 'name': name, 'role': role})
    directors = None
    try:
        sections = _read_sections()
        directors = (sections.get('manager') or {}).get('directors') if sections else None
    except Exception as e:
        print(f'[PASS] directors list not read: {type(e).__name__}')
    if not isinstance(directors, list):
        directors = [{'name': n} for n in DIRECTORS_SEED]
    for d in directors:
        if isinstance(d, dict):
            add(str(d.get('name') or '').strip(), 'director')
    director_keys = _director_names()          # once, not per PIN (_pin_role reads the list each time)
    outside = _outside_keys()
    for rec in (_auth_lists().get('pins') or {}).values():
        if isinstance(rec, dict):
            name = str(rec.get('name') or '').strip()
            if _turnover_key(name) in outside and _name_key(name) not in director_keys:
                continue
            add(name, 'director' if _name_key(name) in director_keys else _team_role(rec))
    return out

pass_api.register(app, me=_pass_me, people=_pass_people, ref=lambda path: db.reference(path))

# ===== TEAM PROFILES, THE ADMIN SIDE (Ashley; Tim, Oct 28 2026) =====
# Levels, PTO and directors' uniform credit (team_extras.py), kept under
# secure/ like the profiles above, for a director or the Admin Team, and each
# person's own for them.
import team_extras
team_extras.register(app, ref=lambda path: db.reference(path), get_all=_firebase_get_all, access=_turnover_access,
                     me=_pass_me, seen=lambda: _seen_me(), people=_pass_people, key_of=_profile_key, today=lambda: _turnover_today(),
                     is_owner=lambda: bool(session.get('owner')),
                     # The Me page (Tim, Oct 30 2026): the Our Team profile, their own PEA, their uniform orders.
                     profile_of=lambda key: _profiles_all().get(key),
                     pea_of=lambda name: pea_mine.scores_for((_read_sections() or {}).get('pea'), name),
                     orders_of=lambda name: [o for o in (((_read_sections() or {}).get('orders') or {}).get('uniformOrders') or [])
                                             if isinstance(o, dict) and _turnover_key(o.get('name')) == _turnover_key(name)],
                     # Profiles (Dec 3 2026): Team Leads open Team Members' and Trainers'.
                     leader=lambda: _badges_leader(), profiles_all=_profiles_all,
                     # A Talent Leader (Dec 11 2026): everyone but directors and the Admin Team.
                     talent=lambda: _area_lead('talent'),
                     # Home's new hire card (Dec 17 2026): their day from the first shift, or off.
                     training_of=lambda name: _training_of(name))

# ===== TIMERS (Oct 28 2026) =====
# The store's recurring task timers on the Lists tab (timers_api.py; the
# screen is static/js/timers.js). Events kept under timers/ in Firebase, one
# record per event. Each cycle is credited to the Lead Captain on Set Ups
# when it came due, or to whoever they handed the timer to.
import timers_api

def _timers_setups():
    sections = _read_sections() or {}
    return (sections.get('setups') or {}).get('posAssignments') or {}

def _timers_open():
    # Timers: Team Leads and up and the shared store devices (secure/devices,
    # made in Manage → Team and sign-in), never a Team Member's or Trainer's
    # own phone or a device nobody made a store device (Tim, Dec 14 2026:
    # "restrict team members access to timers ... iPads that are designated
    # for specific use need access to it, as well as team leads and up").
    # Someone signing in on a store device keeps it: the device is underneath.
    # sign-in.js siTimersOpen says the same.
    return _lead_or_up() or bool(session.get('device'))

timers_api.register(app, me=_pass_me, setups=_timers_setups, ref=lambda path: db.reference(path),
                    tz=levelset_sync.STORE_TZ, may_open=_timers_open)

# ===== HUDDLE (Nov 18 2026) =====
# The pre-huddle and post-huddle for each daypart and the store's focus for
# the month and the week (huddle_api.py; the screen is static/js/huddle.js).
# Events kept under huddle/ in Firebase, one record per event. The Lead
# Captain and who a goal can be given to come from Set Ups.
import huddle_api

def _huddle_timer_events():
    store = app.extensions['timer_store']
    store.ensure()
    return list(store.events.values())

# The shift's numbers are read from what the hub already holds: Know the
# Numbers, waste, food safety and Zone Resets in the saved state (read only),
# and the Timers page's events.
# What to say to the team (Dec 2026): who is new (the first 60 days, Home's
# window, name and day number only) and whose birthday or work anniversary
# it is (name and kind only, never a year or an age), from Profiles.
def _huddle_extras(iso):
    import celebrate_api
    profs = _profiles_all() or {}
    crew = [p for p in (_pass_people() or []) if isinstance(p, dict) and p.get('name')]
    found = [v for v in profs.values() if isinstance(v, dict) and v.get('name')] if isinstance(profs, dict) else []
    d = datetime.strptime(iso, '%Y-%m-%d').date()
    return {'newHires': _training_on(iso),
            'celebrate': [{'name': o['name'], 'kind': o['kind']} for o in celebrate_api.occurrences(crew, found, d, d)]}

def _training_on(iso):
    """Who is in training on `iso`, by today's one answer (first shift, the
    Profiles mark) moved to that day, the way Set Ups moves its New tag
    (new-hires.js nhNewHireOn), so another day's huddle agrees with today's."""
    today = _turnover_today()
    people = _training_people(today)
    if iso == today:
        return people
    try:
        shift = (datetime.strptime(iso, '%Y-%m-%d').date() - datetime.strptime(today, '%Y-%m-%d').date()).days
    except (TypeError, ValueError):
        return people
    out = [{**p, 'day': p['day'] + shift} for p in people if isinstance(p, dict) and isinstance(p.get('day'), int)]
    return [p for p in out if 1 <= p['day'] <= NEW_HIRE_HOME_DAYS]

huddle_api.register(app, me=_pass_me, setups=_timers_setups, ref=lambda path: db.reference(path),
                    tz=levelset_sync.STORE_TZ, sections=lambda: _read_sections(), timer_events=_huddle_timer_events,
                    extras=_huddle_extras)

# ===== SCOREBOARD: THE LEAD MEASURES (Dec 4 2026) =====
# The Scoreboard's six lead measures by week (scoreboard_api.py; the page is
# static/js/scoreboard-week.js), added up from what the hub already holds:
# Levelset's PEAs (the PEA Scores page's read), the saved state (Zone Resets,
# food safety, waste), the Timers and Huddle events and the lists tally.
# Read only; nothing is stored. Team Leads and up and the manager PIN.
import scoreboard_api

def _scoreboard_ratings():
    token = levelset_sync.configured_token()
    if not token:
        return None
    ratings, _, _ = _pea_board_ratings(token)
    return ratings

def _scoreboard_huddles():
    store = app.extensions['huddle_store']
    store.ensure()
    with store.lock:
        return list(store.events.values())

def _scoreboard_waste_limit():
    target = ((_read_sections() or {}).get('manager') or {}).get('wasteTarget')
    return float(target) if isinstance(target, (int, float)) and not isinstance(target, bool) else None

scoreboard_api.register(app, me=lambda: _pass_me(), manager=lambda: bool(session.get('manager')), tz=levelset_sync.STORE_TZ,
                        hours=lambda: None, sections=lambda: _read_sections(), timer_events=_huddle_timer_events,
                        huddle_events=_scoreboard_huddles, ratings=lambda: _scoreboard_ratings(), tally=lambda: _lists_tally(),
                        waste_limit=_scoreboard_waste_limit, day_of=_waste_day_of)

# ===== DIRECTORS' WEEK (Nov 18 2026) =====
# A director's week, mirrored from one Google calendar they share with the
# hub's service account, and the team's requests for their time
# (week_api.py; the screen is static/js/week.js on the Calendar tab). Events
# under week/ in Firebase, one record each; who shares which calendar under
# secure/week. Shown to the team only once a director turns it on.
import week_api

def _week_service_account():
    try:
        return json.loads(_cred_json) if _cred_json else None
    except ValueError:
        return None

week_api.register(app, me=_pass_me, ref=lambda path: db.reference(path), tz=levelset_sync.STORE_TZ,
                  signed_in=lambda: bool(session.get('user') or session.get('manager') or session.get('device')),
                  calendar=week_api.GoogleCalendar(_week_service_account()),
                  dayparts=[name for name, _ in timers_api.FOH_DAYPARTS])

# ===== OFF THE ROSTER (Nov 24 2026) =====
# Why someone came off a day's roster on Set Ups (called in, no-show, sent
# home...), kept for good for Team Leads and up (roster_off_api.py; the
# screen is static/js/roster-off.js). Events under rosterOff/ in Firebase,
# one record each; the roster itself still saves as it always has.
import roster_off_api

roster_off_api.register(app, me=_pass_me, ref=lambda path: db.reference(path))

# ===== WHO LEADS EACH PART OF THE DAY (Dec 24 2026) =====
# daypart_leads.py names a lead for the morning, the afternoon and the night
# from the front's schedule and keeps each swap (the page's part is
# static/js/daypart-leads.js, on top of Set Ups). It writes the leads onto Set
# Ups itself, with a conditional write like any save's, so timers, zones and
# the huddle read them where they always have.
import daypart_leads
LEADS_EVERY = 60                     # seconds between looks, off a load or a sync
_leads = {'running': False, 'again': False, 'at': 0.0, 'sig': None}

def _leads_state():
    with _state_lock:
        at = lambda n: (_cache.get(n) or {}).get('data') or {}
        manager = at('manager')
        named = lambda k: [str(d.get('name') or '') for d in manager.get(k) or [] if isinstance(d, dict)] if isinstance(manager.get(k), list) else []
        return {'rosters': at('rosters').get('fohRoster') or {}, 'setUps': at('setups').get('posAssignments') or {},
                'leaders': named('leaderRoster'), 'directors': named('directors')}

def _leads_off(day):
    """Who came off a day's front schedule (Off the roster): [{name, by, reason}]."""
    store = app.extensions['roster_off_store']
    try:
        store.ensure()
    except Exception as e:
        print(f'[LEADS] off the roster not read: {type(e).__name__}')
        return []
    with store.lock:
        return [{'name': r['name'], 'by': r['by'], 'reason': roster_off_api.REASONS.get(r['reason'], '')}
                for r in roster_off_api.fold(store.events.values()).values() if r['date'] == day and r['side'] == 'foh']

def _leads_pea(name):
    pos = pea_mine.scores_for((_read_sections() or {}).get('pea'), name)['positions']
    return next((x['avg'] for x in pos if x['position'] == 'Team Lead'), None)

def _leads_write(ops):
    with _state_lock:
        entry = _cache.get('setups')
        if entry:
            new = apply_ops(entry['data'], ops)
            if canon(new) != entry['canon']:
                _write_section('setups', new, ops)

def _leads_if_due(now=False):
    """Name and put up the leads in the background: when the schedule changed,
    else at most once a minute, and only if something it reads did."""
    with _state_lock:
        if _cache_cold() or not (_cache.get('rosters') and _cache.get('setups')):
            return
        if _leads['running']:
            _leads['again'] = _leads['again'] or now
            return
        if not now and time.monotonic() - _leads['at'] < LEADS_EVERY:
            return
        t = datetime.now(levelset_sync.STORE_TZ)
        sig = (_cache['rosters']['ver'], _cache['setups']['ver'], t.date().isoformat(), t.hour * 2 + t.minute // 30)
        _leads['at'] = time.monotonic()
        if sig == _leads['sig'] or not any(d >= sig[2] and r for d, r in (_leads_state()['rosters']).items()):
            return
        _leads['running'] = True
    def run():
        done = None
        try:
            app.extensions['leads_store'].fill()
            done = sig
        except Exception as e:
            print(f"[LEADS] not named: {type(e).__name__}: {e}")
        finally:
            with _state_lock:
                again, _leads['again'], _leads['running'], _leads['sig'] = _leads['again'], False, False, done
        if again:
            _leads_if_due(now=True)
    threading.Thread(target=run, daemon=True).start()

daypart_leads.register(app, me=lambda: _pass_me(), ref=lambda path: db.reference(path), tz=levelset_sync.STORE_TZ,
                       sources={'state': lambda: _leads_state(), 'off': lambda d: _leads_off(d), 'pea': lambda n: _leads_pea(n),
                                'write': lambda ops: _leads_write(ops),
                                'team': lambda: [p['name'] for p in _pass_people() if p['role'] in ('lead', 'director')]})

# ===== EMERGENCY CHANGE ORDERS (Dec 14 2026) =====
# A Team Lead short on change asks from the Safe Count page; the ones who
# order the change fund (Admin → Change Fund) see it on Needs you
# (change_fund_api.py, static/js/change-fund.js). Events under changeFund/.
import change_fund_api

change_fund_api.register(app, me=_pass_me, keeper=_turnover_access, ref=lambda path: db.reference(path))

# ===== SYSTEMS (Dec 9 2026) =====
# Was each system done by its deadline (Tim: "for the sake of systems
# completion tracking, to track waste logging"): waste logged by 2:00 PM and
# by close, per side, from the waste log's own times (systems_api.py; the
# board is Scoreboards → Systems, static/js/systems.js). Events (Nothing to
# log, the deadlines) under systems/ in Firebase, one record each.
import systems_api

def _systems_waste_entries():
    return ((_read_sections() or {}).get('waste') or {}).get('entries') or []

systems_api.register(app, me=_pass_me, entries=_systems_waste_entries, ref=lambda path: db.reference(path),
                     tz=levelset_sync.STORE_TZ)

# Systems completion (Tim, Dec 14 2026: "end the year at a 90% systems
# completion"): each finished day's waste, timers and zone resets, kept for
# good under systems/daily/, written once a day beside the lists upkeep.
def _systems_daily_upkeep():
    with _state_lock:
        sections = {name: (_cache.get(name) or {}).get('data') or {} for name in ('ops', 'waste')}
    return app.extensions['systems_upkeep'](sections, _huddle_timer_events())

# ===== CELEBRATE (Dec 4 2026) =====
# Birthdays and work anniversaries from Profiles, and shout-outs
# (celebrate_api.py; the page is static/js/celebrate.js). The team sees the
# name and day only (Tim, Dec 4 2026); the planners, the same people who see
# birthdays in Profiles, see ages and mark how each was celebrated. Events
# under celebrate/ in Firebase, one record each.
import celebrate_api

celebrate_api.register(app, me=lambda: _pass_me(), people=lambda: _pass_people(), profiles=lambda: _profiles_all(),
                       planner=lambda: _turnover_access(), today=lambda: _badges_today(), ref=lambda path: db.reference(path))

# ===== HOME'S LINES (Dec 6 2026) =====
# What a person's Home shows that their phone can't work out (home_lines.py;
# drawn by static/js/home-lines.js): their own celebration and shout-outs, a
# new hire's plan week, a Trainer's own PEAs given and new hires, the Forms
# count for the Admin Team, today's huddles for leaders. One read, nothing
# stored; every part comes from what the hub already holds.
import home_lines

def _home_celebrate(name, is_planner):
    store = app.extensions['celebrate_store']
    store.ensure()
    state = celebrate_api.fold(store.events.values())
    now = datetime.strptime(_badges_today(), '%Y-%m-%d').date()
    crew = [p for p in (_pass_people() or []) if isinstance(p, dict) and p.get('name')]
    profs = [v for v in (_profiles_all() or {}).values() if isinstance(v, dict) and v.get('name')]
    mine = home_lines.celebrate_mine(name, celebrate_api.occurrences(crew, profs, now, now), state['shouts'],
                                     int(time.time() * 1000)) if name else None
    coming = home_lines.planner_coming(celebrate_api.occurrences(crew, profs, now, now + timedelta(days=home_lines.PLAN_DAYS)),
                                       state['marks'], celebrate_api.mark_key) if is_planner else None
    return mine, coming

def _home_plan(name):
    if not _ensure_cache():
        return None
    today = _turnover_today()
    set_ups, rosters, history = _trainee_hours_live()
    people = trainee_hours.report(_profiles_all(), set_ups, rosters, history, _trainee_hours_kept(), today,
                                  plans=_trainee_plans())['people']
    return home_lines.plan_this_week(name, people, datetime.strptime(today, '%Y-%m-%d').date())

def _home_given(name):
    token = levelset_sync.configured_token()
    ratings = _pea_board_ratings(token)[0] if token else None
    if ratings is None:
        return None
    return home_lines.pea_given(name, ratings, datetime.now(levelset_sync.STORE_TZ).date(), pea_board.open_days)

def _home_rate(name):
    """A trainer's own PEA completion (home_lines.pea_rate), from the report
    the New Hires page draws, so Home and that page count alike."""
    if not _ensure_cache():
        return None
    today = _turnover_today()
    set_ups, rosters, history = _trainee_hours_live()
    off = []
    store = app.extensions.get('roster_off_store')
    if store is not None:
        try:
            store.ensure()
            off = list(roster_off_api.fold(store.events.values()).values())
        except roster_off_api.Unavailable:
            pass
    pea_of, pea_source = _new_hire_peas((_read_sections() or {}).get('pea'))
    if pea_source is None:
        return None
    people = trainee_hours.report(_profiles_all(), set_ups, rosters, history, _trainee_hours_kept(), today,
                                  off=off, plans=_trainee_plans(), pea_of=pea_of, pea_source=pea_source,
                                  pairs=_train_pairs(), kept_trainers=_trainee_trainers_kept())['people']
    return home_lines.pea_rate(name, people, today)

def _home_trainees(name):
    if not _ensure_cache():
        return None
    with _state_lock:
        pairs = ((_cache.get('setups') or {}).get('data') or {}).get('trainPairs') or {}
    today = _turnover_today()
    return home_lines.trainees_of(name, pairs, _training_people(today), today)

def _home_huddles():
    store = app.extensions['huddle_store']
    store.ensure()
    with store.lock:
        folded = huddle_api.fold(store.events.values())['huddles']
    tz = levelset_sync.STORE_TZ
    day = datetime.now(tz).date()
    wins = [(n, s, e, s - huddle_api.PRE_OPENS_MIN * huddle_api.MIN)
            for n, s, e in huddle_api.windows(day, timers_api.DEFAULT_CONFIG['hours'], tz)]
    return home_lines.huddles_today(folded, wins, huddle_api.SIDES, day.isoformat())

def _home_locks():
    """Needs you: phones locked out a while, and someone who keeps guessing."""
    if not (session.get('manager') and session.get('director')):
        return None
    phones, alert = [p for p in _guard.locked() if p['long'] and p['back']], _guard.alert()
    return {'phones': phones, 'alert': alert} if phones or alert else None

home_lines.register(app, me=lambda: _seen_me(), sources={
    'planner': lambda: _turnover_access(), 'celebrate': _home_celebrate, 'plan': _home_plan, 'given': _home_given, 'rate': _home_rate,
    'trainees': _home_trainees, 'huddles': _home_huddles,
    'forms_reader': lambda: forms_api._inbox_reader(), 'forms': lambda who=None: forms_api.waiting_count(who),
    'certs': lambda who=None: forms_api.certs_waiting(who),
    'trials': lambda p: app.extensions['trials_store'].waiting_on(p, talented=not p.get('seen') and _area_lead('talent')),
    'growth': lambda p: app.extensions['growth_store'].waiting_on(p),
    'certwatch': lambda p: app.extensions['certwatch_store'].waiting_on(p),
    'leads': lambda p: app.extensions['leads_store'].waiting_on(p),
    'signin': _home_locks})

# ===== HOSPITALITY SUPPLIES (Dec 6 2026) =====
# The hospitality kits' monthly order and the leaders' asks for "as needed"
# items, from the Admin Team's ordering document (hospitality_api.py; the
# page is static/js/hospitality.js, /lists/hospitality). The orderers are
# the people _turnover_access lets in (a director, the manager PIN, the
# Admin Team); Team Leads and up ask. Events under hospitality/ in Firebase,
# one record each.
import hospitality_api

hospitality_api.register(app, me=lambda: _pass_me(), orderer=lambda: _turnover_access(), today=lambda: _badges_today(),
                         ref=lambda path: db.reference(path))

# ===== APPROVED VENDORS (Dec 11 2026) =====
# Which vendor to call for a kind of need, shown on a repair ticket in the
# Forms inbox (vendors_api.py, static/js/vendors.js). Kept and read by the
# inbox's readers (_turnover_access: a director, the manager PIN, the Admin
# Team). Events under vendors/ in Firebase, never a saved-state section.
import vendors_api

vendors_api.register(app, me=lambda: _pass_me(), keeper=lambda: _turnover_access(), ref=lambda path: db.reference(path))

# ===== POINTS: THE ADMIN TEAM'S, AND EACH PERSON'S OWN (Dec 12 2026) =====
# Tim: Points "will be an exclusively admin tool" (Admin → Points); directors
# may look (his pick on the card was the build's recommendation, read only).
# Each team member sees their own points and can add a note for the Admin
# Team; a leader put on a conversation sees it and says when it's done
# (points_api.py). The points stay in the private `points` section; notes
# are events under points/notes in Firebase, never a saved-state section.
import points_api

def _points_keeper():
    """The Admin Team signed in by name, or the owner's Google sign-in."""
    if not session.get('manager'):
        return False
    if session.get('owner'):
        return True
    user = session.get('user') if isinstance(session.get('user'), dict) else {}
    return user.get('role') == 'admin' and bool(str(user.get('name') or '').strip())

def _points_reader():
    if _points_keeper():
        return True
    if not session.get('manager'):
        return False
    user = session.get('user') if isinstance(session.get('user'), dict) else {}
    return user.get('role') == 'director' and bool(str(user.get('name') or '').strip())

def _points_section():
    try:
        return (_read_sections() or {}).get('points') or {}
    except Exception as e:
        print(f'[POINTS] section not read: {type(e).__name__}')
        return {}

points_api.register(app, me=lambda: _pass_me(), seen_me=lambda: _seen_me(), keeper=_points_keeper, reader=_points_reader,
                    points=lambda: _points_section(), ref=lambda path: db.reference(path))

# ===== ACHIEVEMENT BADGES (Nov 23 2026) =====
# Badges worked out from what the hub already keeps for good (badges.py has
# the rules): the list tally, Levelset PEAs, the Pass, Timers, Huddle and the
# hire date. An earned level is kept under badges/earned/<person id>, never
# a saved-state section. Your own on your Me page; Team Leads and up see
# everyone's (Tim, Nov 23 2026). Reading never fails a page: a source that
# can't be read counts for nothing this time, and what was earned stays.
import badges

BADGES_INDEX_SECONDS = 300
BADGES_RECENT_DAYS = 7
_badges = {'index': None, 'at': 0.0, 'earned': None, 'lock': threading.Lock()}

def _badges_events(name):
    store = app.extensions.get(name)
    try:
        store.ensure()
        with store.lock:
            return list(store.events.values())
    except Exception as e:
        print(f'[BADGES] {name} not read: {type(e).__name__}')
        return []

def _badges_index():
    with _badges['lock']:
        if _badges['index'] is not None and time.monotonic() - _badges['at'] < BADGES_INDEX_SECONDS:
            return _badges['index']
    sections = _read_sections() or {}
    try:
        tally = _lists_tally()
    except Exception as e:
        print(f'[BADGES] tally not read: {type(e).__name__}')
        tally = {}
    idx = badges.Index(pea=sections.get('pea'), tally=tally, timer_events=_badges_events('timer_store'),
                       huddle_events=_badges_events('huddle_store'), pass_events=_badges_events('pass_store'),
                       tz=levelset_sync.STORE_TZ)
    with _badges['lock']:
        _badges['index'], _badges['at'] = idx, time.monotonic()
    return idx

def _badges_earned():
    if _badges['earned'] is None:
        got = db.reference(badges.EARNED_PATH).get()
        _badges['earned'] = got if isinstance(got, dict) else {}
    return _badges['earned']

def _badges_for(people, today):
    """[(person, view)] for each {name, role}; anything newly earned is written."""
    idx, earned = _badges_index(), _badges_earned()
    try:
        profiles = _profiles_all() if people else {}
    except Exception as e:
        print(f'[BADGES] profiles not read: {type(e).__name__}')
        profiles = {}
    profiles = profiles if isinstance(profiles, dict) else {}
    now, out = int(time.time() * 1000), []
    for p in people:
        pid = _pass_key(p['name'])
        prof = profiles.get(_profile_key(p['name']))
        person = {'name': p['name'], 'id': pid, 'role': p.get('role') or 'member',
                  'hireDate': prof.get('hireDate') if isinstance(prof, dict) else ''}
        view, changed = badges.board(idx, person, today, earned.get(pid), now)
        if changed is not None:
            try:
                db.reference(f'{badges.EARNED_PATH}/{pid}').set(changed)
                earned[pid] = changed
            except Exception as e:
                print(f'[BADGES] earned not written: {type(e).__name__}')
        out.append((person, view))
    return out

def _badges_today():
    return datetime.now(levelset_sync.STORE_TZ).date().isoformat()

def _badges_leader():
    p = _pass_me()
    return bool(session.get('manager')) or bool(p and p.get('role') in ('lead', 'director', 'manager', 'admin'))

def _badges_reply(body, status=200):
    resp = jsonify(body)
    resp.status_code = status
    resp.headers['Cache-Control'] = 'no-store'
    return resp

@app.route('/api/me/badges')
def my_badges():
    """The signed-in person's own badges (me-page.js; Home's "New badge");
    with ?as=, the person Tim is viewing as (_seen_me)."""
    p = _seen_me()
    if not p or p.get('id') == 'director':
        return _badges_reply({'name': None})
    try:
        _, view = _badges_for([p], _badges_today())[0]
    except Exception as e:
        print(f'[BADGES] not worked out: {type(e).__name__}: {e}')
        return _badges_reply({'error': 'Couldn’t load badges.'}, 503)
    return _badges_reply({'name': p['name'], **view})

@app.route('/api/team/badges')
def team_badges():
    """Someone's badges (?name=), or with no name the badges the team earned
    in the last week, newest first: Team Leads and up."""
    if not _badges_leader():
        return _badges_reply({'error': 'Team Leads and up.'}, 403)
    name = re.sub(r'\s+', ' ', str(request.args.get('name') or '')).strip()[:80]
    try:
        people = _pass_people()
        if name:
            match = next((x for x in people if _turnover_key(x['name']) == _turnover_key(name)), {'name': name, 'role': 'member'})
            _, view = _badges_for([match], _badges_today())[0]
            return _badges_reply({'name': match['name'], **view})
        now, recent = int(time.time() * 1000), []
        for person, view in _badges_for(people, _badges_today()):
            for b in badges.fresh(_badges_earned().get(person['id']), now, BADGES_RECENT_DAYS):
                recent.append({'person': person['name'], **b})
    except Exception as e:
        print(f'[BADGES] team not worked out: {type(e).__name__}: {e}')
        return _badges_reply({'error': 'Couldn’t load badges.'}, 503)
    recent.sort(key=lambda r: -r['at'])
    return _badges_reply({'recent': recent[:40], 'quarterLabel': badges.quarter_label(badges.quarter_of(_badges_today()))})

# ===== LEADERBOARDS (Dec 11 2026) =====
# Team, Trainers and Leaders boards (leaderboards.py has the rules), each
# person seeing their tier's tabs (Tim, Dec 11 2026). Worked out from what
# the hub already keeps: the list tally (and the ticks the saved state still
# holds), Set Ups and its history, Levelset's PEAs, Timers, Huddle, Celebrate,
# the waste log's deadlines (Systems), food safety walkthroughs; the one new
# record is when each half-day's Set Ups was first ready, under
# leaderboards/setups/<date>, never a saved-state section. Worked out at most
# every LB_SECONDS a period, then cut down per person.
import leaderboards

LB_SECONDS = 300
LB_SPOT_DAYS = 100        # Set Ups days read: a quarter, and a week before it for the PEAs
_lb = {'built': {}, 'lock': threading.Lock(), 'ready': None, 'ready_lock': threading.Lock()}

def _lb_ratings(pea):
    """Levelset's PEAs as [{at, employee, leader, position}]: Levelset itself
    when it answers (90 days), else the last sync saved in the pea section."""
    token = levelset_sync.configured_token()
    live = _pea_board_ratings(token)[0] if token else None
    if live is not None:
        return live
    pea = pea if isinstance(pea, dict) else {}
    ratings = pea.get('peaRatings') if isinstance(pea.get('peaRatings'), dict) else {}
    lst = lambda k: ratings.get(k) if isinstance(ratings.get(k), list) else []
    names, positions, out = lst('names'), lst('positions'), []
    for r in lst('rows'):
        try:
            out.append({'at': str(r[0]), 'employee': names[r[1]], 'position': positions[r[4]],
                        'leader': names[r[3]] if isinstance(r[3], int) and 0 <= r[3] < len(names) else ''})
        except (IndexError, TypeError, KeyError):
            continue
    return out

def _lb_ready_all():
    """Every half-day's Set Ups record, read once and kept in memory."""
    with _lb['ready_lock']:
        if _lb['ready'] is None:
            got = db.reference(leaderboards.SETUPS_PATH).get()
            _lb['ready'] = got if isinstance(got, dict) else {}
        return _lb['ready']

def _lb_trainer_rate():
    """A trainer's new hire PEA rate (home_lines.pea_rate), the New Hires
    page's report built once for all of them."""
    try:
        if not _ensure_cache():
            return None
        today = _turnover_today()
        set_ups, rosters, history = _trainee_hours_live()
        off = []
        store = app.extensions.get('roster_off_store')
        if store is not None:
            try:
                store.ensure()
                off = list(roster_off_api.fold(store.events.values()).values())
            except roster_off_api.Unavailable:
                pass
        pea_of, pea_source = _new_hire_peas((_read_sections() or {}).get('pea'))
        if pea_source is None:
            return None
        people = trainee_hours.report(_profiles_all(), set_ups, rosters, history, _trainee_hours_kept(), today,
                                      off=off, plans=_trainee_plans(), pea_of=pea_of, pea_source=pea_source,
                                      pairs=_train_pairs(), kept_trainers=_trainee_trainers_kept())['people']
    except Exception as e:
        print(f'[LEADERBOARDS] trainer rate not read: {type(e).__name__}')
        return None
    return lambda name: home_lines.pea_rate(name, people, today)

def _lb_sources(now_ms):
    tz = levelset_sync.STORE_TZ
    today = datetime.now(tz).date()
    sections = _read_sections() or {}
    ops = sections.get('ops') if isinstance(sections.get('ops'), dict) else {}
    setups = sections.get('setups') if isinstance(sections.get('setups'), dict) else {}
    history = sections.get('history') if isinstance(sections.get('history'), dict) else {}
    posa = setups.get('posAssignments') if isinstance(setups.get('posAssignments'), dict) else {}
    setup_history = history.get('setupHistory')
    try:
        tally = dict(_lists_tally())
    except Exception as e:
        print(f'[LEADERBOARDS] tally not read: {type(e).__name__}')
        tally = {}
    # The days the saved state still holds ticks for, today included, counted now.
    ticks = ops.get('zoneChecklistState') if isinstance(ops.get('zoneChecklistState'), dict) else {}
    for day in ticks:
        if isinstance(day, str) and re.match(r'^\d{4}-\d{2}-\d{2}$', day) and day <= today.isoformat():
            rec = list_tally.tally_day(day, ticks.get(day), posa, setup_history, tally.get(day))
            if rec:
                tally[day] = rec
    pea = sections.get('pea') if isinstance(sections.get('pea'), dict) else {}
    waste_days = []
    store = app.extensions.get('systems_store')
    if store is not None:
        try:
            store.ensure()
            cfg, nones = systems_api.fold(store.events.values())
            first = leaderboards.period_range('quarter', today)[0]
            waste_days = systems_api.waste_checks(_systems_waste_entries(), nones, cfg, tz, first, today, now_ms)
        except Exception as e:
            print(f'[LEADERBOARDS] systems not read: {type(e).__name__}')
    first_spot = (today - timedelta(days=LB_SPOT_DAYS)).isoformat()
    try:
        ready = _lb_ready_all()
    except Exception as e:
        print(f'[LEADERBOARDS] set ups ready not read: {type(e).__name__}')
        ready = {}
    return {'tz': tz, 'people': _pass_people(), 'ratings': _lb_ratings(pea),
            'aliases': pea.get('peaNameAliases') if isinstance(pea.get('peaNameAliases'), dict) else {},
            'tally': tally, 'spots': leaderboards.spots_by_day(posa, setup_history, first_spot, today.isoformat()),
            'timer_events': _badges_events('timer_store'), 'huddle_events': _badges_events('huddle_store'),
            'celebrate_events': _badges_events('celebrate_store'), 'waste_days': waste_days,
            'food_safety': ops.get('foodSafetyWalkthroughs') if isinstance(ops.get('foodSafetyWalkthroughs'), dict) else {},
            'setups_ready': ready, 'trainer_rate': _lb_trainer_rate()}

def _lb_built(period):
    with _lb['lock']:
        got = _lb['built'].get(period)
        if got and time.monotonic() - got[0] < LB_SECONDS:
            return got[1]
    now_ms = int(time.time() * 1000)
    built = leaderboards.build(_lb_sources(now_ms), period, datetime.now(levelset_sync.STORE_TZ).date(), now_ms)
    with _lb['lock']:
        _lb['built'][period] = (time.monotonic(), built)
    return built

@app.route('/api/leaderboards')
def leaderboards_board():
    """The boards for the signed-in person's tier (?period=week|month|quarter);
    under View as, that person's (_seen_me)."""
    p = _seen_me()
    if not p:
        return _badges_reply({'error': 'Sign in to see the leaderboards.'}, 401)
    period = request.args.get('period') if request.args.get('period') in leaderboards.PERIODS else 'week'
    try:
        built = _lb_built(period)
    except Exception as e:
        print(f'[LEADERBOARDS] not worked out: {type(e).__name__}: {e}')
        return _badges_reply({'error': 'Couldn’t load the leaderboards.'}, 503)
    me_name = p['name'] if p.get('id') != 'director' else ''
    return _badges_reply({'me': me_name, 'role': p.get('role'), **leaderboards.view_for(built, p.get('role'), me_name)})

@app.route('/api/leaderboards/setups', methods=['POST'])
def leaderboards_setups():
    """A page's note on a half-day's Set Ups (leaderboards.js): counted for
    someone signed in by name; a shared PIN or a store device is noted
    without a name, so it times the half-day but credits nobody."""
    if not _pass_me() and not session.get('device'):
        return _badges_reply({'error': 'Sign in.'}, 401)
    body = request.get_json(silent=True) if request.content_length and request.content_length < 2000 else None
    tz = levelset_sync.STORE_TZ
    try:
        note = leaderboards.clean_ready(body if isinstance(body, dict) else {}, datetime.now(tz).date())
    except ValueError:
        return _badges_reply({'error': 'Not a Set Ups note.'}, 400)
    me = _pass_me()
    by = me['name'] if me and me.get('id') != 'director' else ''
    k = leaderboards.setups_key(note['side'], note['half'])
    try:
        ready = _lb_ready_all()
        with _lb['ready_lock']:
            old = (ready.get(note['date']) or {}).get(k)
            new = leaderboards.note_ready(old, note, by, int(time.time() * 1000))
            if new != old:
                db.reference(f"{leaderboards.SETUPS_PATH}/{note['date']}/{k}").set(new)
                ready.setdefault(note['date'], {})[k] = new
    except Exception as e:
        print(f'[LEADERBOARDS] set ups note not kept: {type(e).__name__}')
        return _badges_reply({'error': 'Not kept.'}, 503)
    return _badges_reply({'ok': True, 'ready': bool(new.get('ready'))})

# ===== TRIALS (Dec 3 2026) =====
# Trainer and Team Lead trials, rebuilt from the playbooks (trials_api.py; the
# page is static/js/trials.js, /talent/trials). Events under trials/ in
# Firebase, one record each; the old trackers' trials in the saved `people`
# section are carried over once and those keys are left as they are. The
# numbers on a trial are read from what the badges already read (Levelset
# PEAs, the list tally, huddles), never typed in.
import trials_api

TRIAL_PEA_GOAL = 80             # the Trainer Playbook's quarterly PEAs (p.20)

def _trials_facts(name, kind):
    """What the hub knows about someone before a trial and at its end: their
    level against the one the trial starts from, and their PEAs."""
    import team_extras as te
    key = _turnover_key(name)
    role = next((p['role'] for p in _pass_people() if _turnover_key(p['name']) == key), 'member')
    level = te.level_of(db.reference(f'{te.LEVELS_PATH}/{_profile_key(name)}').get(), role)
    pos = (pea_mine.scores_for((_read_sections() or {}).get('pea'), name) or {}).get('positions') or []
    from_level = {'member': 'member', 'trainer': 'cert_member', 'lead': 'cert_trainer'}[kind]
    return {'level': te.LEVEL_LABEL.get(level, ''), 'needs': te.LEVEL_LABEL[from_level],
            'levelOk': level in te.LEVEL_IDS and te.LEVEL_IDS.index(level) >= te.LEVEL_IDS.index(from_level),
            'peas': len(pos), 'crushing': len([p for p in pos if p.get('tier') == 'crushing'])}

def _trials_numbers(v):
    if v['kind'] == 'member':
        return []                               # their PEAs are on the evaluation, their hours on New Hires
    idx = _badges_index()
    ls = idx.levelset_name(v['name'])
    gave = idx.gave.get(ls, []) if ls else []
    who = badges.key(v['name'])
    today = _badges_today()
    if v['kind'] == 'trainer':
        start, end = badges.quarter_bounds(badges.quarter_of(today))
        q = [g for g in gave if start <= g[0] < end]
        label = badges.quarter_label(badges.quarter_of(today))
        return [{'n': len(q), 'of': TRIAL_PEA_GOAL, 'label': f'PEAs given in {label}', 'src': 'Levelset'},
                {'n': len({w for _, w in q}), 'of': 0, 'label': f'People rated in {label}', 'src': 'Levelset'}]
    since = v['start']
    return [{'n': len([g for g in gave if g[0] >= since]), 'of': 0, 'label': 'PEAs given in the trial', 'src': 'Levelset'},
            {'n': len([d for d in idx.huddles.get(who, []) if d >= since]), 'of': 0, 'label': 'Huddles set and closed', 'src': 'Huddle'},
            {'n': len([d for d in idx.handoffs.get(who, []) if d >= since]), 'of': 0, 'label': 'Handoffs finished as Lead Captain', 'src': 'Zone Resets'}]

def _trials_legacy():
    sections = _read_sections()
    if sections is None:                        # not read yet: carry over next time, never as empty
        raise RuntimeError('saved state not read')
    return sections.get('people') or {}

trials_api.register(app, me=_pass_me, seen=lambda: _seen_me(), ref=lambda path: db.reference(path), legacy=_trials_legacy,
                    today=_badges_today, numbers=_trials_numbers, people=_pass_people,
                    talent=lambda: _area_lead('talent'),   # a Talent Leader starts a trial and changes its coach (Dec 11 2026)
                    facts=_trials_facts, certify=lambda review: forms_api.send_certification(review))

# ===== TALENT: THE COMMAND CENTER (Dec 23 2026) =====
# Who needs the talent director, who comes next and where everyone is
# (talent_api.py; the page is static/js/talent-center.js, /talent). Put
# together from New Hires' report, Levelset's PEAs, Profiles, levels, trials
# and the departure log, all kept in memory already; only the check-ins are
# new, one record each under secure/talent/events, never a saved-state
# section.
import growth_api
import talent_api
import team_extras as _talent_extras

def _talent_trials():
    """(the open trials, may_start or None): a director picks who starts trials
    once Trials has that setting (trials_store.may_start)."""
    store = app.extensions['trials_store']
    store.ensure()
    store.carry_over(_trials_legacy)
    with store.lock:
        trials = trials_api.fold(list(store.events.values()))
    return trials_api.board(trials, _badges_today())[0], getattr(store, 'may_start', None)

def _talent_numbers(who, today):
    out = {'peaGoal': scoreboard_api.GOALS['pea']}
    ratings = _scoreboard_ratings()
    if ratings is not None:
        out['peas'] = pea_board.board(ratings, full=True, today=date.fromisoformat(today))['month']['perDay']
    if _turnover_access() and who.get('role') != 'lead':      # retention stays with directors and the Admin Team
        out['kept'] = talent_api.kept_90(_turnover_all(), date.fromisoformat(today))
    return out

def _talent_sources(who):
    """What talent_api.build reads, but the check-ins. A part that can't be
    read leaves its lines out; the page still draws."""
    if not _ensure_cache():
        raise talent_api.Unavailable()
    today = _badges_today()
    def part(name, read, empty):
        try:
            return read()
        except Exception as e:
            print(f'[TALENT] {name} not read: {type(e).__name__}')
            return empty
    try:
        profiles, people = _profiles_all(), _pass_people()
        set_ups, rosters, history = _trainee_hours_live()
        kept, left = _trainee_hours_kept(), _left_team(profiles, rosters, today)
        pea_of, _ = _new_hire_peas((_read_sections() or {}).get('pea'))
        report = trainee_hours.report(profiles, set_ups, rosters, history, kept, today, plans=_trainee_plans(), pea_of=pea_of, left=left)
    except Exception as e:
        print(f'[TALENT] not read: {type(e).__name__}')
        raise talent_api.Unavailable()
    trials, may_start = part('trials', _talent_trials, ([], None))
    owner = who.get('role') in trials_api.OWNERS
    start = may_start() if callable(may_start) else owner or who.get('role') == 'lead'
    gone = {_turnover_key(n) for n in left}
    certs = part('certifications', lambda: forms_api.certs_waiting('director') or [], [])
    return {
        'people': [p for p in people if _turnover_key(p['name']) not in gone],
        'profiles': profiles, 'profile_key': _profile_key,
        'levels': part('levels', lambda: db.reference(_talent_extras.LEVELS_PATH).get() or {}, {}),
        'report': report, 'pea_of': pea_of, 'trials': trials, 'kinds': trials_api.KINDS,
        'start_of': lambda name, hired: trainee_hours.first_shift(name, rosters, kept, hired, history, after=trainee_hours.START_DAYS, set_ups=set_ups),
        'certs': [c['name'] for c in certs], 'may': {'start': bool(start), 'decide': owner},
        'numbers': part('numbers', lambda: _talent_numbers(who, today), {}),
        'growth': lambda names: part('growth goals', lambda: app.extensions['growth_store'].for_talent(names, who), None),
        'watch': lambda: part('certification flags', lambda: app.extensions['certwatch_store'].for_talent(who), None),
    }

talent_api.register(app, me=_pass_me, seen=lambda: _seen_me(), access=_talent_access,
                    director=_turnover_access,
                    sources=_talent_sources, today=_badges_today, ref=lambda path: db.reference(path))

# Growth goals that get followed up (growth_api.py; the page's part is
# static/js/growth.js; Tim, Dec 23 2026): set by whoever keeps talent, on
# their coach's Needs you the day they are due. Events under secure/growth/.
def _growth_keeper(p):
    if p.get('seen'):                       # View as: what that person would see
        return p.get('role') in ('director', 'admin') or (p.get('role') == 'lead' and 'talent' in _areas_of(p.get('name')))
    return _talent_access()

def _growth_same(a, b):
    """One person. Two names both on the team today are two people, however
    alike; the loose match is only for a name the PIN list has since respelt."""
    ka, kb = _turnover_key(a), _turnover_key(b)
    if not ka or not kb or ka == kb:
        return bool(ka) and ka == kb
    if 'growth_names' not in _this_call:
        _this_call.growth_names = {_turnover_key(p['name']) for p in _pass_people()}
    return not (ka in _this_call.growth_names and kb in _this_call.growth_names) and trials_api.same_person(a, b)

def _growth_finished(p):
    """(the trials decided, the Certification Reviews this person may read)
    with what each says to work on next."""
    tz = levelset_sync.STORE_TZ
    day = lambda ms: datetime.fromtimestamp((ms or 0) / 1000, tz).date().isoformat()
    store = app.extensions['trials_store']
    store.ensure()
    with store.lock:
        trials = [t for t in trials_api.fold(list(store.events.values())).values() if t['decision'] and not t['removed']]
    out = [{'name': t['name'], 'kind': trials_api.KINDS[t['kind']]['label'], 'outcome': t['decision']['outcome'],
            'idp': t['decision'].get('idp') or '', 'date': day(t['decision']['at'])} for t in trials]
    try:
        # View as: what that person reads, never more (a Talent Leader reads no reviews).
        role = p.get('role') if p.get('seen') else None
        reviews = [] if role == 'lead' else forms_api.cert_reviews(role)
    except Exception as e:
        print(f'[GROWTH] reviews not read: {type(e).__name__}')
        reviews = []
    return out, [dict(r, date=day(r.pop('at'))) for r in reviews]

def _growth_known(name):
    pea_of, _ = _new_hire_peas((_read_sections() or {}).get('pea'))
    sched = trainee_hours.schedule_name(_profiles_all().get(_profile_key(name)) or {}) or name
    days = {}
    for day, rows in _trainee_hours_kept().items():
        for r in rows if isinstance(rows, list) else ():
            if isinstance(r, list) and len(r) == 5 and trainee_hours.name_key(r[0]) in (trainee_hours.name_key(sched), trainee_hours.name_key(name)):
                days.setdefault(day, set()).add(r[2])
    return (pea_of(name) or {}).get('ratings') or [], days

growth_api.register(app, me=lambda: _pass_me(), seen=lambda: _seen_me(), keeper=lambda p: _growth_keeper(p), people=lambda: _pass_people(), same=_growth_same,
                    sources={'finished': lambda p: _growth_finished(p), 'known': lambda name: _growth_known(name)},
                    today=lambda: _badges_today(), ref=lambda path: db.reference(path))

# Earning and keeping certification by the month (cert_watch.py; the page's
# part is static/js/cert-watch.js; Tim, Dec 23 2026): who is green, or not, at
# the last Thursday of each month. It reads levels, Levelset's PEAs, trials and
# the reviews; what a leader did about it is under secure/certWatch/.
import cert_watch

def _certwatch_may(p):
    """keep: sees the flags; decide: a director, who holds the conversation;
    paper: directors and the Admin Team, who make the pay and level changes."""
    role = p.get('role')
    decide = role in trials_api.OWNERS
    return {'keep': bool(_growth_keeper(p)), 'decide': decide, 'paper': decide or role == 'admin'}

def _certwatch_team():
    if not _ensure_cache():
        raise talent_api.Unavailable()
    today = _badges_today()
    try:
        profiles = _profiles_all()
        gone = {_turnover_key(n) for n in _left_team(profiles, _trainee_hours_live()[1], today)}
        levels = db.reference(_talent_extras.LEVELS_PATH).get() or {}
        pea_of, _ = _new_hire_peas((_read_sections() or {}).get('pea'))
        in_trial = [t['name'] for t in _talent_trials()[0] if t['kind'] == 'member']
        with_admin = [c['name'] for c in forms_api.certs_waiting('director') or []]
        decided, reviews = _growth_finished({'role': 'director', 'seen': True})
    except Exception as e:
        print(f'[CERT WATCH] not read: {type(e).__name__}')
        raise talent_api.Unavailable()
    held = [(r['name'], r['date']) for r in reviews if not r['passed'] and r['level'] == 'cert_member']
    held += [(t['name'], t['date']) for t in decided if t['kind'] == trials_api.KINDS['member']['label'] and t['outcome'] != 'certify']
    out = []
    for p in _pass_people():
        name = p['name']
        if p.get('role') != 'member' or _turnover_key(name) in gone:
            continue
        rec = levels.get(_profile_key(name))
        rec = rec if isinstance(rec, dict) else {}
        if rec.get('level') not in (None, 'member', 'cert_member'):
            continue
        mine = lambda names: any(_growth_same(n, name) for n in names)
        out.append({'name': name, 'ratings': (pea_of(name) or {}).get('ratings') or [], 'certified': rec.get('level') == 'cert_member',
                    'since': datetime.fromtimestamp(rec['at'], levelset_sync.STORE_TZ).date() if rec.get('at') else None,
                    'waiting': mine(with_admin), 'trial': mine(in_trial),
                    'held': max((date.fromisoformat(d) for n, d in held if _growth_same(n, name)), default=None)})
    return out

def _certwatch_pay(name, since):
    """The day a removal's pay change starts: the HR file's entry marked
    'Certification removed' since the talk. The date only, never the rate."""
    try:
        dates = [str(e.get('effective') or '') for e in _pay_entries(name)
                 if e.get('reason') == 'Certification removed' and str(e.get('effective') or '') >= since]
    except Exception as e:
        print(f'[CERT WATCH] pay date not read: {type(e).__name__}')
        return ''
    return max(dates, default='')

cert_watch.register(app, me=lambda: _pass_me(), seen=lambda: _seen_me(), may=lambda p: _certwatch_may(p), same=lambda a, b: _growth_same(a, b),
                    sources={'team': lambda: _certwatch_team(), 'set_level': lambda n, l: _cert_set_level(n, l), 'pay': lambda n, s: _certwatch_pay(n, s)},
                    today=lambda: _badges_today(), ref=lambda path: db.reference(path))

# Talent and Meetings on the Calendar page (calendar_api.py; the tabs are
# static/js/calendar-tabs.js; Tim, Dec 24 2026: one Calendar, a tab for each).
# Events under secure/calendars/; who a session is for comes from Talent's own
# read, never from the page.
import calendar_api

def _calendar_known(who):
    """(everyone Talent follows with their Day 1 and check-ins, the booked
    trials), without whoever is looking."""
    store = app.extensions['talent_store']
    store.ensure()
    with store.lock:
        checkins = talent_api.fold(list(store.events.values()))
    got = dict(_talent_sources(who), growth=None, watch=None)
    page = talent_api.build(_badges_today(), checkins=checkins, viewer=who['name'], **got)
    day = calendar_api._day
    team = [{'name': p['name'], 'start': day(p['start']), 'held': [d for d in (day(c['date']) for c in p['checkins']) if d]}
            for p in page['people'] if p.get('start')]
    trials = []
    for t in got['trials']:
        if trials_api.same_person(t['name'], who['name']):
            continue
        e = t.get('evaluation') if isinstance(t.get('evaluation'), dict) else {}
        label = (trials_api.KINDS.get(t['kind']) or {}).get('label', '') + ' trial'
        trials.append({'id': t['id'], 'name': t['name'], 'label': label, 'start': day(t.get('start')), 'evaluation': day(e.get('date')), 'time': e.get('time') or '',
                       'note': label + (f', coach {t["coach"]}' if t.get('coach') else '')})
    try:
        booked = app.extensions['certwatch_store'].booked()
    except Exception as e:                      # the rest of the month still draws
        print(f'[CALENDARS] certification evaluations not read: {type(e).__name__}')
        booked = []
    trials += [{'id': '', 'name': n, 'label': '', 'start': None, 'evaluation': day(d), 'time': '', 'note': 'Certified Team Member'}
               for n, d in booked if not trials_api.same_person(n, who['name'])]
    return team, trials

calendar_api.register(app, me=lambda: _pass_me(), seen=lambda: _seen_me(), keeper=lambda p: _growth_keeper(p), people=lambda: _pass_people(),
                      sources=lambda p: _calendar_known(p), today=lambda: _badges_today(), ref=lambda path: db.reference(path))

# ===== SCHEDULE BUILDER (Dec 3 2026) =====
# The week's schedule built and published in the hub in place of HotSchedules
# (schedule_api.py; the page is static/js/schedule-builder.js,
# /schedule/build). Shifts, the rules and their changes live under sched/ in
# Firebase, one record a shift, never a saved-state section. The rules read
# birthdays from Profiles and who has left from the turnover
# log; nothing here writes the saved rosters (the page does, through the
# roster import's own path).
import schedule_api

def _schedule_departed():
    return _departed(db.reference(TURNOVER_PATH).get() or {}, _auth_lists().get('pins') or {})

_schedule = schedule_api.register(app, me=_pass_me, ref=lambda path: db.reference(path), today=_badges_today,
                                  people=_pass_people, profiles=_profiles_all,
                                  departed=_schedule_departed)

# The team's requests (Tim, Dec 3 2026: phase 2 of the scheduler): releasing
# and picking up shifts, time off and availability, answered by a director,
# the Admin Team or the manager PIN (schedule_requests.py; the pages are
# static/js/schedule-requests.js). Events under sched/requests/ in Firebase,
# never a saved-state section. Off for the team until a director turns it on.
import schedule_requests
schedule_requests.register(app, me=_pass_me, ref=lambda path: db.reference(path), today=_badges_today, sched=_schedule)

# The numbers a week is built from (Tim, Dec 4 2026: "Build the numbers
# first"; phase 3 of the scheduler, part 1): each day's sales forecast, the
# store's 15-minute sales, the people needed and productivity
# (schedule_numbers.py; the pages are static/js/schedule-numbers.js). Under
# sched/ in Firebase, never a saved-state section.
import schedule_numbers
schedule_numbers.register(app, sched=_schedule, today=_badges_today)

# ===== HOME: EACH PERSON'S OWN (Tim, Nov 25 2026) =====
# What someone keeps on their Home and in what order (right-now.js rnPrefs,
# home-edit.js): one record a person under homePrefs/<Pass id> in Firebase,
# never a saved-state section, so it never touches /api/state/sync. Only the
# signed-in person's own, by name; the shared PINs carry no name and keep
# the default. The ids are the page's (RN_ITEMS); the server only checks
# their shape, so a section added later needs nothing here.
HOME_PREFS_PATH = 'homePrefs'
HOME_PREF_ID = re.compile(r'^[a-z]{2,16}$')
HOME_PREF_MAX = 40

def _home_pref_ids(v):
    if not isinstance(v, list):
        return None
    out = []
    for x in v[:HOME_PREF_MAX]:
        if isinstance(x, str) and HOME_PREF_ID.match(x) and x not in out:
            out.append(x)
    return out

# What their banner shows (Tim, Dec 8 2026: "the option of customization to
# the team ... only a minority of people will go in and customize"): '' is
# Automatic, the hub's pick; else one of their sections (right-now.js
# RN_BANNER_PICKS), checked for its shape only.
def _home_banner(v):
    return v if isinstance(v, str) and HOME_PREF_ID.match(v) else ''

def _home_me():
    p = _pass_me()
    return p if p and p.get('id') != 'director' and p.get('name') else None

# Each role's default Home (Tim, Dec 6 2026: directors "set (and lock) each
# role's default Home"): one record a layout under homeDefaults/<layout>
# (team, lead, admin, director; right-now.js RN_LAYOUTS): the order, what is
# hidden, and what is locked (a locked section stays as the director set it,
# shown or hidden, for everyone on that role). It rides on /api/me/home's
# read, so a phone asks nothing more; kept in memory HOME_DEFAULTS_KEEP
# seconds. A director by name or the owner's Google sign-in sets it.
HOME_DEFAULTS_PATH = 'homeDefaults'
HOME_LAYOUTS = ('team', 'lead', 'admin', 'director')
HOME_DEFAULTS_KEEP = 10 * 60
_home_defaults_kept = {'at': 0.0, 'data': None}

def _home_defaults_clean(rec):
    rec = rec if isinstance(rec, dict) else {}
    return {'order': _home_pref_ids(rec.get('order')) or [], 'hidden': _home_pref_ids(rec.get('hidden')) or [],
            'locked': _home_pref_ids(rec.get('locked')) or [], 'at': int(rec.get('at') or 0), 'by': str(rec.get('by') or '')[:80]}

def _home_defaults(fresh=False):
    kept = _home_defaults_kept
    if not fresh and kept['data'] is not None and time.time() - kept['at'] < HOME_DEFAULTS_KEEP:
        return kept['data']
    try:
        got = db.reference(HOME_DEFAULTS_PATH).get()
    except Exception as e:
        print(f'[HOME] role defaults not read: {type(e).__name__}')
        return kept['data'] or {}
    got = got if isinstance(got, dict) else {}
    data = {k: _home_defaults_clean(got[k]) for k in HOME_LAYOUTS if isinstance(got.get(k), dict) and got[k].get('at')}
    kept.update(at=time.time(), data=data)
    return data

def _home_sets_defaults():
    if session.get('manager') and session.get('director'):
        return True
    p = _pass_me()
    return bool(p and p.get('role') == 'director' and p.get('id') != 'director')

@app.route('/api/home/defaults', methods=['GET', 'POST'])
def home_defaults():
    if request.method == 'GET':
        if not _pass_me():
            return _badges_reply({'error': 'Sign in to see this.'}, 401)
        return _badges_reply({'roles': _home_defaults(), 'canSet': _home_sets_defaults()})
    if not _home_sets_defaults():
        return _badges_reply({'error': 'Only a director can set a role’s Home.'}, 403)
    body = request.get_json(silent=True) or {}
    layout = body.get('layout')
    if layout not in HOME_LAYOUTS:
        return _badges_reply({'error': 'That isn’t a role.'}, 400)
    ref = db.reference(f'{HOME_DEFAULTS_PATH}/{layout}')
    try:
        if body.get('reset'):
            ref.delete()
        else:
            order, hidden, locked = (_home_pref_ids(body.get(k)) for k in ('order', 'hidden', 'locked'))
            if order is None or hidden is None or locked is None:
                return _badges_reply({'error': 'That isn’t a Home layout.'}, 400)
            ref.set({'order': order, 'hidden': hidden, 'locked': locked, 'at': int(time.time() * 1000),
                     'by': (_pass_me() or {}).get('name') or ''})
    except Exception as e:
        print(f'[HOME] role default not saved: {type(e).__name__}')
        return _badges_reply({'error': 'Couldn’t save. Try again.'}, 503)
    return _badges_reply({'ok': True, 'roles': _home_defaults(fresh=True)})

@app.route('/api/me/home', methods=['GET', 'POST'])
def my_home():
    p = _home_me()
    if request.method == 'GET':
        seen = _seen_me()                          # View as: that person's own choices, to look at only
        if seen and seen.get('seen'):
            p = seen
    if not p:
        return _badges_reply({'error': 'Sign in with your own PIN to change your Home.'}, 403)
    ref = db.reference(f"{HOME_PREFS_PATH}/{p['id']}")
    if request.method == 'GET':
        try:
            got = ref.get()
        except Exception as e:
            print(f'[HOME] not read: {type(e).__name__}')
            return _badges_reply({'error': 'Couldn’t load your Home.'}, 503)
        got = got if isinstance(got, dict) else {}
        return _badges_reply({'order': _home_pref_ids(got.get('order')) or [], 'hidden': _home_pref_ids(got.get('hidden')) or [],
                              'banner': _home_banner(got.get('banner')), 'at': int(got.get('at') or 0), 'roles': _home_defaults()})
    body = request.get_json(silent=True) or {}
    order, hidden = _home_pref_ids(body.get('order')), _home_pref_ids(body.get('hidden'))
    if order is None or hidden is None:
        return _badges_reply({'error': 'That isn’t a Home layout.'}, 400)
    banner = _home_banner(body.get('banner'))
    rec = {'order': order, 'hidden': hidden, 'banner': banner, 'at': int(time.time() * 1000), 'name': p['name']}
    try:
        ref.set(rec)
    except Exception as e:
        print(f'[HOME] not saved: {type(e).__name__}')
        return _badges_reply({'error': 'Couldn’t save. Try again.'}, 503)
    return _badges_reply({'ok': True, 'order': order, 'hidden': hidden, 'banner': banner, 'at': rec['at']})

# ===== CALENDAR: WHAT EACH PERSON SHOWS (Tim, Dec 23 2026) =====
# The kinds of event someone turned on or off on the Calendar
# (calendar-page.js): one record a person under calendarPrefs/<Pass id> in
# Firebase, never a saved-state section. Only what differs from their role's
# start is kept ({food: false}), so a promotion brings the new role's kinds.
# The signed-in person's own, by name; the ids are the page's (EVENT_KINDS).
CALENDAR_PREFS_PATH = 'calendarPrefs'
CALENDAR_KIND_ID = re.compile(r'^[a-z][a-z_]{1,23}$')

def _calendar_kinds(v):
    if not isinstance(v, dict):
        return None
    return {k: x for k, x in list(v.items())[:40] if isinstance(k, str) and CALENDAR_KIND_ID.match(k) and isinstance(x, bool)}

@app.route('/api/me/calendar', methods=['GET', 'POST'])
def my_calendar():
    p = _home_me()
    if request.method == 'GET':
        seen = _seen_me()                          # View as: that person's own choices, to look at only
        if seen and seen.get('seen'):
            p = seen
    if not p:
        return _badges_reply({'error': 'Sign in with your own PIN to keep your calendar.'}, 403)
    ref = db.reference(f"{CALENDAR_PREFS_PATH}/{p['id']}")
    if request.method == 'GET':
        try:
            got = ref.get()
        except Exception as e:
            print(f'[CALENDAR] choices not read: {type(e).__name__}')
            return _badges_reply({'error': 'Couldn’t load your calendar.'}, 503)
        got = got if isinstance(got, dict) else {}
        return _badges_reply({'kinds': _calendar_kinds(got.get('kinds')) or {}, 'at': int(got.get('at') or 0)})
    kinds = _calendar_kinds((request.get_json(silent=True) or {}).get('kinds'))
    if kinds is None:
        return _badges_reply({'error': 'That isn’t a calendar choice.'}, 400)
    at = int(time.time() * 1000)
    try:
        ref.set({'kinds': kinds, 'at': at, 'name': p['name']})
    except Exception as e:
        print(f'[CALENDAR] choices not saved: {type(e).__name__}')
        return _badges_reply({'error': 'Couldn’t save. Try again.'}, 503)
    return _badges_reply({'ok': True, 'kinds': kinds, 'at': at})

# ===== START SERVER =====

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=int(os.environ.get('PORT', 5000)))
