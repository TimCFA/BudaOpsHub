"""Forms (Tim, Oct 21 2026): the store's Connecteam forms, rebuilt in the
hub. The page draws every form from static/forms/form-definitions.js
(forms-engine.js); this is the server side the engine talks to, at
/api/forms:

  POST /submit                           anyone signed in (a leader-only form needs a leader); a public form (the
                                         Applicant Questionnaire, /apply) with no sign-in
  GET  /open/<form>                      a staged form's open visits (the vendor log)
  POST /<form>/<id>/stage/<stage>        finish a staged visit (check out)
  GET  /submissions?formId&status&store  the inbox
  GET  /submission/<form>/<id>           one submission
  POST /submission/<form>/<id>/status    working on it / waiting (on what) / done, with a note
  GET  /board                            the team's board: where each repair or supply request stands
  GET  /mine                             everything the person asking sent, and where it stands
  GET  /file/<form>/<id>/<field>/<i>     a photo, file or signature
  POST /submission/<form>/<id>/attach    add a file to the ticket (multipart)
  GET  /attachment/<form>/<id>/<att>     one of the ticket's files
  GET  /definitions                      the forms directors added (and hid), and every form's access
  POST /definitions                      add or change one (a manager session)
  POST /access/<form>                    who can send a form and who reads it (a director)

Who reads what: the inbox is for directors, the manager PIN and the Admin
Team; the sensitive forms only for a director, except injury reports, which
the Admin Team reads too. Nothing here is reachable through the state proxy: submissions,
files and added forms live under forms/ in Firebase, written only by these
routes.

Who can send each form and who reads what's sent (Tim, Dec 17 2026: "how
do i change access to form to different levels"; he picked a setting for
every form, built-in ones too): Manage → Forms. Sending is Everyone (anyone
signed in), Trainers and up, Team Leads and up, or Directors and Admin
(anyone who opens Manage); reading is the inbox's readers, Directors and the
Admin Team, or Directors only. A form nobody changed keeps what it was built
with (`default_access`); a change is kept under forms/access/<form>, never a
saved-state section, and only a director makes one.

The built-in forms' rules come from forms_meta.json (tools/forms_meta.js
reads them out of form-definitions.js); an added form's from its own
definition.

Attachments (Tim, Dec 3 2026: "attach pdfs, invoices, and anything else in
regards to the help ticket that needs to be permanently kept and stored for
long term record keeping"): whoever can read a submission can add files to
it from its page in the inbox, at any time after it came in: an invoice, a
quote, a PDF, photos, a Word or Excel file. They are kept for good: there is
no route that removes one. The bytes go to Firebase (never Render's disk,
which a deploy wipes) under forms/attach/<att id>, in chunks well under
Firebase's size of a single value, read back and checked against their
SHA-256 before the ticket says it has them; the ticket keeps a line per file
(name, kind, size, who, when, the hash) under its own attachments. Opening one
goes through the same check as reading the ticket, so a sensitive form's
files stay with directors.

Where each request stands, for the team (Tim, Dec 11 2026: "make it plainly
obvious which items have been moved to in-progress, done ... this platform is
meant to create visibility from our team to know what tasks she is working on
and the progress of each one"; Aaliyah, the Admin Team, moves them). The
steps are Sent (new), Seen (marked by itself the first time someone who reads
the inbox opens it), Working on it, Waiting (on a vendor, a part, an
approval, a director or something else, said in `waitingOn`) and Done. The
Board shows the forms in BOARD_FORMS to everyone signed in by name or the
manager PIN (Tim: "Only repair or supply requests should go on the shared
board for now"): what it is, where, the step, the last note and who moved it,
never who sent it. Mine shows a person everything they sent under their own
sign-in, steps and notes, except an anonymous report (it has no name) and a
sensitive form's notes (the steps only). The inbox's reads are kept in memory
SUBS_KEEP seconds and dropped on every write here, so the Board and Mine
don't download every submission on each look.
"""
import base64
import hashlib
import io
import json
import os
import re
import secrets
import time
from collections import defaultdict
from datetime import datetime
from zoneinfo import ZoneInfo

from firebase_admin import db
from flask import Response, jsonify, request, session

ROOT = 'forms'
SUBS = ROOT + '/subs'          # forms/subs/<form>/<id> = the record (no files)
FILES = ROOT + '/files'        # forms/files/<id>/<field>/<i> = {t: mime, d: base64}
CUSTOM = ROOT + '/custom'      # forms/custom/<form> = an added form's definition
ACCESS = ROOT + '/access'      # forms/access/<form> = {send, read, by, at}: a form's access, where a director changed it

STORES = ('buda', 'west_buda')
STATUSES = ('new', 'seen', 'in_progress', 'waiting', 'done')
MOVES = ('in_progress', 'waiting', 'done')      # what a reader sets; Seen marks itself, Sent is the start
ACTIVE = ('new', 'seen', 'in_progress', 'waiting')
WAITING_ON = {'vendor': 'a vendor', 'part': 'a part', 'approval': 'an approval', 'director': 'a director', 'other': 'something else'}
BOARD_FORMS = ('repair_request',)
BOARD_DONE_DAYS = 7            # Done stays on the board a week
SUBS_KEEP = 60                 # seconds the inbox's read is kept for the Board and Mine
AREA_NAMES = {'kitchen': 'Kitchen', 'front': 'Front counter', 'drive_thru': 'Drive-thru', 'dining': 'Dining room',
              'restroom': 'Restrooms', 'outside': 'Outside / parking', 'office': 'Office', 'other': 'Other'}
LEADER_ROLES = ('lead', 'admin', 'director')
# Who can send a form, narrowest last; who reads what's sent, widest first.
SEND_LEVELS = ('all', 'trainer', 'lead', 'directors')
READ_LEVELS = ('inbox', 'admin', 'directors')
ACCESS_KEEP = 60               # seconds the access changes are kept in memory
ID_RE = re.compile(r'^[a-z][a-z0-9_]{0,47}$')
SUB_ID_RE = re.compile(r'^[0-9a-f]{8,24}$')
MAX_BODY = 24 * 1024 * 1024    # a few phone photos, already shrunk on the phone
MAX_VALUES = 64 * 1024         # the answers, without files
IMAGE_MAX_BYTES = 2 * 1024 * 1024
PDF_MAX_BYTES = 4 * 1024 * 1024
IMAGE_MAX_SIDE = 1600
SUBMITS_PER_HOUR = 30
INBOX_LIMIT = 300

# ----- attachments on a ticket -----
ATTACH = ROOT + '/attach'      # forms/attach/<att id>/c<n> = a base64 chunk
ATTACH_MAX_BYTES = 10 * 1024 * 1024
ATTACH_CHUNK = 1536 * 1024     # 2 MB once base64; a Firebase value may be 10 MB
ATTACH_MAX = 40                # files on one ticket
ATTACH_ID_RE = re.compile(r'^a[0-9a-f]{8,24}$')
# kind → (mime, extensions, open in the browser rather than download)
ATTACH_KINDS = {
    'pdf': ('application/pdf', ('pdf',), True),
    'jpg': ('image/jpeg', ('jpg', 'jpeg'), True),
    'png': ('image/png', ('png',), True),
    'gif': ('image/gif', ('gif',), True),
    'webp': ('image/webp', ('webp',), True),
    'heic': ('image/heic', ('heic', 'heif'), False),
    'docx': ('application/vnd.openxmlformats-officedocument.wordprocessingml.document', ('docx',), False),
    'xlsx': ('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ('xlsx',), False),
    'pptx': ('application/vnd.openxmlformats-officedocument.presentationml.presentation', ('pptx',), False),
    'doc': ('application/msword', ('doc',), False),
    'xls': ('application/vnd.ms-excel', ('xls',), False),
    'csv': ('text/csv', ('csv',), False),
    'txt': ('text/plain', ('txt',), False),
}

with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'forms_meta.json'), encoding='utf-8') as _f:
    BUILT_IN = json.load(_f)

_submits = defaultdict(list)
_subs_kept = {'at': 0, 'data': None}


def _all_subs():
    """Every submission, kept SUBS_KEEP seconds (dropped on every write here)."""
    if _subs_kept['data'] is None or time.time() - _subs_kept['at'] > SUBS_KEEP:
        raw = db.reference(SUBS).get() or {}
        _subs_kept.update(at=time.time(), data=raw if isinstance(raw, dict) else {})
    return _subs_kept['data']


def _changed():
    _subs_kept.update(at=0, data=None)


# ----- who is asking -----

def _user():
    return session.get('user') or {}

def _is_leader():
    return bool(session.get('manager')) or _user().get('role') in LEADER_ROLES

def _signed_in():
    """Sending a form takes a sign-in (Tim, Dec 7 2026: "Form completion should
    require someone to be signed in"): a name, or the manager PIN."""
    return bool(session.get('manager')) or bool(_user().get('name'))

def _inbox_reader():
    """'director', 'manager', 'admin' or None."""
    if session.get('manager'):
        return 'director' if session.get('director') else 'manager'
    return 'admin' if _user().get('role') == 'admin' else None

# Sensitive forms the Admin Team reads too (Tim, Oct 22 2026: injury reports
# go to directors and admin); the other sensitive ones stay with directors.
# The Admin Team also keeps the applicants' questionnaires (hiring; Tim, Dec 17 2026).
# And the certification reviews, which move pay (Dec 17 2026).
ADMIN_READS_SENSITIVE = ('injury_report', 'applicant', 'certification')

def _can_read(meta, form_id='', who=None):
    who = who or _inbox_reader()
    if not who:
        return False
    read = meta.get('read') or default_access(meta, form_id)['read']
    if read == 'inbox':
        return True
    if read == 'admin':
        return who in ('director', 'admin')
    return who == 'director'


def _may_send(level):
    """Is the person asking at this sending level? Directors and Admin is
    anyone who opens Manage (a director, the Admin Team, the manager PIN)."""
    if level == 'all':
        return True
    role = _user().get('role')
    if level == 'trainer':
        return _is_leader() or (role == 'trainer' and bool(_user().get('name')))
    if level == 'lead':
        return _is_leader()
    return bool(session.get('manager')) or role in ('admin', 'director')

SEND_REFUSED = {'trainer': 'Sign in as a Trainer or up to send this.', 'lead': 'Sign in as a leader to send this.',
                'directors': 'Only directors and the Admin Team send this.'}


def waiting_count(who=None):
    """How many submissions the person asking can read are still 'new' (Home's
    line for the Admin Team, home_lines.py, which keeps the answer half an
    hour: this reads every submission)."""
    allforms = db.reference(SUBS).get() or {}
    n = 0
    for form_id, recs in (allforms.items() if isinstance(allforms, dict) else []):
        meta = _meta(form_id)
        if meta and _can_read(meta, form_id, who) and isinstance(recs, dict):
            n += sum(1 for r in recs.values() if isinstance(r, dict) and r.get('status') in ('new', 'seen'))
    return n


# ----- the Certification Review (Tim, Dec 17 2026) -----
# "if the eval ends with a score of 2.5 or better, checks yes to all the
# required items like mastery of all positions, completed pathway ... and
# then select ready to proceed then it sends to the admin team a
# notification of sorts that someone passed their certification eval and
# now needs to have a few items changed ie their pay rate for the following
# pay period". The rule is worked out here when it is sent (`passed` on the
# record), so the Admin Team's list never depends on a page.
CERT_FORM = 'certification'
CERT_PASS = 2.5
CERT_NEEDS = (('score', 'A score of 2.5 or better'), ('pathway', 'Pathway assignments done'),
              ('peas', 'Green on every PEA'), ('recommend', 'Ready to proceed'))
# What the Admin Team does once someone passes, in order (Tim, Dec 18 and
# Dec 23 2026: "changing the payrate, communicating to the team member when
# their pay rate change will take affect, communicating to the team a
# celebratory message announcing the persons certification"). `level` is the
# Admin Team's approval: ticking it makes the person certified on the hub
# (their level under Profiles, `set_level` from app.py; Dec 18: "once the
# admin team completes their portion and confirms ... it will officially
# switch that team member over"). It waits for the pay rate
# (CERT_BEFORE_APPROVAL), the announcement comes after it, and unticking it
# puts back the level they had. The ticket is Done when every step is.
CERT_TODO = (('pay', 'Pay rate raised for the next pay period'),
             ('tell', 'Tell them when their new pay starts'),
             ('level', 'Approved: make them certified on the hub'),
             ('cfa', 'CFA permissions changed for their new level'),
             ('keys', 'Passwords and keys handed over'),
             ('announce', 'Announce it to the team'))
CERT_BEFORE_APPROVAL = ('pay',)
CERT_AFTER_APPROVAL = ('cfa', 'keys', 'announce')
# Passwords and keys only for a leader (Tim, Dec 23 2026: "access to
# passwords and keys if they are becoming a leader").
CERT_KEYS_LEVELS = ('cert_lead', 'cert_director')
CERT_LEVELS = ('cert_member', 'cert_trainer', 'cert_lead', 'cert_director')


def cert_result(values):
    """{passed, missing: [what isn't met], score} for a Certification Review's answers."""
    v = values if isinstance(values, dict) else {}
    try:
        score = float(v.get('eval_score'))
    except (TypeError, ValueError):
        score = None
    met = {'score': score is not None and score >= CERT_PASS, 'pathway': v.get('pathway') is True,
           'peas': v.get('peas') == 'yes', 'recommend': v.get('recommend') == 'yes'}
    missing = [k for k, _ in CERT_NEEDS if not met[k]]
    return {'passed': not missing, 'missing': missing, 'score': score}


def send_certification(review):
    """A Certification Review sent by a trial's decision (trials_api.py; Tim,
    Dec 23 2026: the evaluation done in the hub), kept as the form keeps one,
    so the Admin Team's steps start the same way. One a trial: asked again
    after a lost answer, it is the one already there."""
    sub_id = hashlib.sha256(f"trial|{review['trial']}".encode()).hexdigest()[:18]   # an id like any other (SUB_ID_RE)
    ref = db.reference(f'{SUBS}/{CERT_FORM}/{sub_id}')
    if ref.get():
        return sub_id
    by = review['by']
    values = {'store': 'buda', 'employee': review['name'], 'level': review['level'], 'eval_date': review['date'],
              'eval_score': review['score'], 'pathway': True, 'peas': 'yes', 'recommend': 'yes',
              'idp': review['idp'], 'name': by['name']}
    ref.set({'id': sub_id, 'formId': CERT_FORM, 'version': 2, 'store': 'buda', 'status': 'new',
             'createdAt': int(time.time() * 1000), 'values': values, 'files': {}, 'fileKinds': {}, 'anonymous': False,
             'submittedBy': by['name'], 'lang': 'en', 'passed': cert_result(values)['passed'], 'from': 'trial',
             'signedIn': {'name': by['name'], 'role': by['role']},
             **({'clearedOn': _store_day(time.time() * 1000)} if cert_result(values)['passed'] else {})})
    _changed()
    print(f'[FORMS] {CERT_FORM} {sub_id} from a trial')
    return sub_id


def cleared_on(rec):
    """The day someone passed and was cleared for what's next (Tim, Dec 23
    2026: "when they officially pass their evaluation and are cleared for next
    steps, and then secondarily when their pay rate will or did take effect").
    Kept once, here: the day the passed review was sent, store time. A review
    from before it was kept has the day it came in. '' when it isn't a pass."""
    if not isinstance(rec, dict) or not rec.get('passed'):
        return ''
    if rec.get('clearedOn'):
        return str(rec['clearedOn'])
    try:
        return _store_day(rec['createdAt'])
    except (KeyError, TypeError, ValueError):
        return ''


def _store_day(ms):
    return datetime.fromtimestamp(ms / 1000, ZoneInfo('America/Chicago')).date().isoformat()


def cleared_reviews():
    """Every passed review as {id, name, level, clearedOn}, newest first. No
    check of who asks: the caller answers for that (app.py's pay routes)."""
    recs = _all_subs().get(CERT_FORM)
    out = [{'id': r.get('id'), 'name': _name((r.get('values') or {}).get('employee')), 'level': (r.get('values') or {}).get('level') or '',
            'clearedOn': cleared_on(r), 'at': r.get('createdAt') or 0}
           for r in (recs.values() if isinstance(recs, dict) else []) if isinstance(r, dict) and r.get('passed')]
    return sorted(out, key=lambda x: x['at'], reverse=True)


def cert_todo(rec):
    done = rec.get('todo') if isinstance(rec.get('todo'), dict) else {}
    return [dict({'key': k, 'label': l, 'done': False}, **{a: b for a, b in (done.get(k) if isinstance(done.get(k), dict) else {}).items() if a != 'was'})
            for k, l in CERT_TODO
            if k != 'keys' or (rec.get('values') or {}).get('level') in CERT_KEYS_LEVELS]


def certs_waiting(who=None):
    """Passed Certification Reviews whose changes aren't all made yet, for those
    who read them (Needs you and Admin, the Admin Team's), oldest first; None
    for someone who can't read them."""
    who = who or _inbox_reader()
    meta = _meta(CERT_FORM) if who else None
    if not meta or not _can_read(meta, CERT_FORM, who):
        return None
    out = []
    recs = _all_subs().get(CERT_FORM)
    for r in (recs.values() if isinstance(recs, dict) else []):
        if not isinstance(r, dict) or not r.get('passed') or r.get('status') == 'done':
            continue
        if all(t.get('done') for t in cert_todo(r)):
            continue
        v = r.get('values') or {}
        out.append({'id': r.get('id'), 'name': str(v.get('employee') or '')[:80], 'level': v.get('level') or '',
                    'at': r.get('createdAt'), 'clearedOn': cleared_on(r)})
    out.sort(key=lambda x: x.get('at') or 0)
    return out


def cert_reviews(who=None):
    """Every Certification Review sent as a form, for a growth goal's start
    (growth_api.ideas), for those who read them; one a trial's decision sent
    is the trial's own."""
    who = who or _inbox_reader()
    meta = _meta(CERT_FORM) if who else None
    if not meta or not _can_read(meta, CERT_FORM, who):
        return []
    recs = _all_subs().get(CERT_FORM)
    out = []
    for r in (recs.values() if isinstance(recs, dict) else []):
        if isinstance(r, dict) and r.get('from') != 'trial':
            v = r.get('values') if isinstance(r.get('values'), dict) else {}
            out.append({'name': str(v.get('employee') or '')[:80], 'passed': bool(r.get('passed')), 'level': v.get('level') or '',
                        'idp': re.sub(r'\s+', ' ', str(v.get('idp') or '')).strip()[:300], 'at': r.get('createdAt')})
    return out


# ----- forms -----

def _custom_defs():
    raw = db.reference(CUSTOM).get() or {}
    return {k: v for k, v in raw.items() if isinstance(v, dict)} if isinstance(raw, dict) else {}

_access_kept = {'at': 0, 'data': None}

def _access_all():
    """Every access change a director made, kept ACCESS_KEEP seconds (each
    inbox read asks for every form's)."""
    now = time.time()
    if _access_kept['data'] is None or now - _access_kept['at'] > ACCESS_KEEP:
        raw = db.reference(ACCESS).get() or {}
        _access_kept.update(at=now, data={k: v for k, v in raw.items() if isinstance(v, dict)} if isinstance(raw, dict) else {})
    return _access_kept['data']

def default_access(meta, form_id):
    """What a form was built with: a leaders-only form is Team Leads and up;
    a sensitive one is directors only, an injury report directors and the
    Admin Team."""
    send = 'lead' if meta.get('audience') == 'leaders' else 'all'
    if not meta.get('sensitive'):
        read = 'inbox'
    else:
        read = 'admin' if form_id in ADMIN_READS_SENSITIVE else 'directors'
    return {'send': send, 'read': read}

def access_of(form_id, base=None):
    base = base or _base_meta(form_id)
    if not base:
        return None
    out = default_access(base, form_id)
    changed = _access_all().get(form_id) or {}
    if base.get('public') and not base.get('custom'):
        out['public'] = True     # sent at /apply with no sign-in: who sends it never narrows
        changed = {k: v for k, v in changed.items() if k != 'send'}
    if changed.get('send') in SEND_LEVELS:
        out['send'] = changed['send']
    if changed.get('read') in READ_LEVELS:
        out['read'] = changed['read']
    return out

def _meta(form_id):
    """A form's rules, with who sends it (`send`) and who reads it (`read`);
    `sensitive` is any read narrower than the inbox's (Mine then shows the
    steps without the notes)."""
    base = _base_meta(form_id)
    if not base:
        return None
    a = access_of(form_id, base)
    return dict(base, send=a['send'], read=a['read'], sensitive=a['read'] != 'inbox')

def _base_meta(form_id):
    if form_id in BUILT_IN:
        return BUILT_IN[form_id]
    d = _custom_defs().get(form_id)
    if not d:
        return None
    files = [[f['id'], f['type'], 1 if f['type'] == 'signature' else 4]
             for f in d.get('fields', []) if f.get('type') in ('photo', 'file', 'signature')]
    return {'audience': d.get('audience', 'all'), 'sensitive': bool(d.get('sensitive')),
            'files': {'': files} if files else {}, 'hidden': bool(d.get('hidden')), 'custom': True}


# ----- files -----

# A file field's data URL says its type and, from the page, its name
# (data:<type>;name=<name>;base64,...). The bytes still decide what it is.
MIME_EXT = {'application/pdf': 'pdf', 'application/msword': 'doc', 'application/vnd.ms-excel': 'xls',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
            'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
            'text/csv': 'csv', 'text/plain': 'txt', 'image/heic': 'heic', 'image/heif': 'heic'}
IMAGE_KINDS = ('jpg', 'png', 'gif', 'webp')

def _decode(data_url, kind):
    """A data URL from the page → (mime, bytes) to keep, or None. Photos are
    re-saved as JPEG no wider than IMAGE_MAX_SIDE (the phone has shrunk them
    already); a file may also be a PDF, a Word, Excel or text file (Tim, Dec 3
    2026), up to PDF_MAX_BYTES, told by its first bytes; a signature is a PNG."""
    m = re.match(r'^data:([a-z]+/[a-z0-9.+-]*)(?:;name=([^;,]*))?;base64,(.*)$', data_url or '', re.S)
    if not m:
        return None
    mime = m.group(1)
    try:
        raw = base64.b64decode(m.group(3), validate=False)
    except Exception:
        return None
    if len(raw) > PDF_MAX_BYTES:
        return None
    if kind == 'file':
        from urllib.parse import unquote
        name = unquote(m.group(2) or '') or ('file.' + MIME_EXT.get(mime, ''))
        found = attach_kind(name, raw)
        if not found:
            return None
        if found not in IMAGE_KINDS:
            return (ATTACH_KINDS[found][0], raw)
    elif not mime.startswith('image/'):
        return None
    try:
        from PIL import Image
        img = Image.open(io.BytesIO(raw))
        img.load()
    except Exception:
        return None
    if kind == 'signature':
        out = io.BytesIO()
        img.convert('RGBA').save(out, 'PNG', optimize=True)
        return ('image/png', out.getvalue()) if out.tell() <= IMAGE_MAX_BYTES else None
    img = img.convert('RGB')
    img.thumbnail((IMAGE_MAX_SIDE, IMAGE_MAX_SIDE))
    out = io.BytesIO()
    img.save(out, 'JPEG', quality=80, optimize=True)
    return ('image/jpeg', out.getvalue()) if out.tell() <= IMAGE_MAX_BYTES else None

def _keep_files(sub_id, prefix, allowed, files):
    """Save the stage's files; → ({field: count}, {field: [kind, ...]}) or an
    error message. The kinds let the inbox show a Word file as a file, not a
    broken picture."""
    if not isinstance(files, dict):
        return {}, {}
    allowed = {f[0]: (f[1], f[2]) for f in allowed}
    counts, kept = {}, []
    for field, items in files.items():
        if field not in allowed or not isinstance(items, list):
            return f'Unexpected file for {field}'
        kind, most = allowed[field]
        items = [x for x in items if x][:most]
        for i, item in enumerate(items):
            got = _decode(item, kind)
            if not got:
                return 'One of the photos or files could not be read. Try a different one.'
            kept.append((f'{prefix}{field}', i, got))
        if items:
            counts[f'{prefix}{field}'] = len(items)
    kinds = {}
    for key, i, (mime, data) in kept:
        db.reference(f'{FILES}/{sub_id}/{key}/{i}').set({'t': mime, 'd': base64.b64encode(data).decode('ascii')})
        kinds.setdefault(key, []).append(next((k for k, v in ATTACH_KINDS.items() if v[0] == mime), 'file'))
    return counts, kinds


def attach_kind(filename, raw):
    """What a file is, by its first bytes and its name → a key of
    ATTACH_KINDS, or None. The name alone never decides it."""
    ext = (filename or '').rsplit('.', 1)[-1].lower() if '.' in (filename or '') else ''
    head = raw[:16]
    if head.startswith(b'%PDF'):
        return 'pdf'
    if head.startswith(b'\xff\xd8\xff'):
        return 'jpg'
    if head.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'png'
    if head.startswith(b'GIF87a') or head.startswith(b'GIF89a'):
        return 'gif'
    if head[:4] == b'RIFF' and head[8:12] == b'WEBP':
        return 'webp'
    if head[4:8] == b'ftyp' and head[8:12] in (b'heic', b'heix', b'mif1', b'msf1', b'hevc', b'heim', b'heis'):
        return 'heic'
    if head.startswith(b'PK\x03\x04') and ext in ('docx', 'xlsx', 'pptx'):
        return ext
    if head.startswith(b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1') and ext in ('doc', 'xls'):
        return ext
    if ext in ('csv', 'txt') and b'\x00' not in raw:
        try:
            raw.decode('utf-8')
        except UnicodeDecodeError:
            try:
                raw.decode('cp1252')
            except UnicodeDecodeError:
                return None
        return ext
    return None

def attach_name(filename, kind):
    """A tidy file name ending in its kind's extension."""
    base = os.path.basename(str(filename or '').replace('\\', '/'))
    stem = base.rsplit('.', 1)[0] if '.' in base else base
    stem = re.sub(r'[^\w .()&,+-]+', ' ', stem, flags=re.U)
    stem = re.sub(r'\s+', ' ', stem).strip(' .')[:100] or 'Attachment'
    ext = base.rsplit('.', 1)[-1].lower() if '.' in base else ''
    return f'{stem}.{ext if ext in ATTACH_KINDS[kind][1] else ATTACH_KINDS[kind][1][0]}'

def _attach_public(atts):
    """The ticket's files, oldest first, for the page."""
    out = [dict(v, id=k) for k, v in (atts.items() if isinstance(atts, dict) else []) if isinstance(v, dict)]
    out.sort(key=lambda a: a.get('at') or 0)
    return out


# ----- checks -----

def _too_many(ip):
    now = time.time()
    hits = [t for t in _submits[ip] if now - t < 3600]
    _submits[ip] = hits
    if len(hits) >= SUBMITS_PER_HOUR:
        return True
    hits.append(now)
    return False

KEY_RE = re.compile(r'^[A-Za-z0-9_-]{1,80}$')

def _keys_ok(v, depth=0):
    # Field and option ids only: Firebase refuses keys with . $ # [ ] /
    if depth > 6:
        return False
    if isinstance(v, dict):
        return all(isinstance(k, str) and KEY_RE.match(k) and _keys_ok(x, depth + 1) for k, x in v.items())
    if isinstance(v, list):
        return all(_keys_ok(x, depth + 1) for x in v)
    return True

def _clean_values(values):
    if not isinstance(values, dict) or not _keys_ok(values):
        return None
    try:
        size = len(json.dumps(values))
    except (TypeError, ValueError):
        return None
    return values if size <= MAX_VALUES else None

def _leader_choice_used(meta, values):
    for field, opts in (meta.get('leader_options') or {}).items():
        if values.get(field) in opts:
            return True
    return False

def _name(v):
    return str(v)[:80] if isinstance(v, str) and v.strip() else None


def _summary(record, meta):
    vals = record.get('values') or {}
    return {k: vals.get(k) for k in meta.get('open_summary', []) if k in vals}


def _first(name):
    return str(name or '').strip().split(' ')[0] if name else ''


def _title(form_id, rec, meta=None):
    """What a request is, in a line: a repair's "What is broken?", a supply
    request's items, else the form's own title."""
    vals = rec.get('values') or {}
    if form_id == 'repair_request':
        if vals.get('kind') == 'supplies':
            items = [str((r or {}).get('item') or '').strip() for r in (vals.get('items') or []) if isinstance(r, dict)]
            items = [i for i in items if i]
            if not items:
                return 'Supplies'
            return 'Supplies: ' + ', '.join(items[:2]) + (f' +{len(items) - 2} more' if len(items) > 2 else '')
        return str(vals.get('what') or 'Repair').strip()[:80]
    return (meta or {}).get('title') or form_id.replace('_', ' ').capitalize()


def _step(rec):
    """The latest word on a request: its status, what it waits on, the last note, who and when."""
    hist = [x for x in (rec.get('history') or []) if isinstance(x, dict)]
    last = hist[-1] if hist else {}
    note = next((x.get('note') for x in reversed(hist) if x.get('note')), '')
    return {'status': rec.get('status') or 'new', 'waitingOn': rec.get('waitingOn') or '',
            'note': note, 'by': _first(last.get('by')), 'at': last.get('at') or rec.get('createdAt')}


def board_items(now_ms=None):
    """The team's board: every request on a BOARD_FORMS form still open, and
    those done in the last BOARD_DONE_DAYS days. Never who sent it."""
    now_ms = now_ms or int(time.time() * 1000)
    out = []
    for form_id in BOARD_FORMS:
        recs = _all_subs().get(form_id)
        for r in (recs.values() if isinstance(recs, dict) else []):
            if not isinstance(r, dict) or r.get('status') not in STATUSES:
                continue
            step = _step(r)
            if r['status'] == 'done' and now_ms - (step['at'] or 0) > BOARD_DONE_DAYS * 86400000:
                continue
            vals = r.get('values') or {}
            out.append(dict(step, id=r.get('id'), formId=form_id, title=_title(form_id, r),
                            kind='supplies' if vals.get('kind') == 'supplies' else 'repair',
                            area=AREA_NAMES.get(vals.get('area'), ''), urgency=vals.get('urgency') or '',
                            vendor=r.get('vendor') or '', createdAt=r.get('createdAt')))
    out.sort(key=lambda x: x.get('at') or 0, reverse=True)
    return out


def mine_items(name):
    """Everything this person sent under their own sign-in, newest first."""
    key = ' '.join(str(name or '').lower().split())
    if not key:
        return []
    out = []
    for form_id, recs in _all_subs().items():
        meta = _meta(form_id) if ID_RE.match(str(form_id)) else None
        if not meta or not isinstance(recs, dict):
            continue
        for r in recs.values():
            if not isinstance(r, dict) or r.get('anonymous') or r.get('status') not in STATUSES:
                continue
            who = ' '.join(str((r.get('signedIn') or {}).get('name') or '').lower().split())
            if who != key:
                continue
            private = bool(meta.get('sensitive'))
            hist = [{'status': x.get('status'), 'waitingOn': x.get('waitingOn') or '', 'by': _first(x.get('by')), 'at': x.get('at'),
                     'note': '' if private else str(x.get('note') or '')}
                    for x in (r.get('history') or []) if isinstance(x, dict)]
            step = _step(r)
            if private:
                step['note'] = ''
            out.append(dict(step, id=r.get('id'), formId=form_id, title=_title(form_id, r, meta), history=hist,
                            onBoard=form_id in BOARD_FORMS, vendor=r.get('vendor') or '', createdAt=r.get('createdAt')))
    out.sort(key=lambda x: x.get('createdAt') or 0, reverse=True)
    return out[:100]


def register(app, client_ip, set_level=None, pay_starts=None):
    """Add the /api/forms routes to the app. `set_level(name, level)` sets
    someone's level on Profiles (None takes it off) and returns the one they
    had, for a Certification Review's approval. `pay_starts(name, since)` is
    the date their certified pay starts (an ISO date or ''), for the message
    that tells them; never the rate itself."""

    def body():
        if (request.content_length or 0) > MAX_BODY:
            return None
        return request.get_json(silent=True) or {}

    @app.route('/api/forms/submit', methods=['POST'])
    def forms_submit():
        p = body()
        if p is None:
            return jsonify({'error': 'That is too much to send at once. Try fewer photos.'}), 413
        form_id = str(p.get('formId') or '')
        meta = _meta(form_id) if ID_RE.match(form_id) else None
        if not meta or meta.get('hidden'):
            return jsonify({'error': 'Unknown form'}), 404
        # Every form takes a sign-in but the public ones (the Applicant
        # Questionnaire, Tim, Dec 17 2026: someone applying has no PIN), and
        # a public form takes no files.
        public = bool(meta.get('public')) and not meta.get('custom')
        if not _signed_in() and not public:
            return jsonify({'error': 'Sign in to send a form.'}), 401
        if public and p.get('files'):
            return jsonify({'error': 'This form takes no files.'}), 400
        if meta.get('stages') and p.get('stage') not in (None, meta['stages'][0]):
            return jsonify({'error': 'Start with the first step'}), 400
        values = _clean_values(p.get('values'))
        if values is None:
            return jsonify({'error': 'The answers could not be read'}), 400
        if not _may_send(meta.get('send', 'all')):
            return jsonify({'error': SEND_REFUSED.get(meta.get('send'), 'Not allowed')}), 403
        if _leader_choice_used(meta, values) and not _is_leader():
            return jsonify({'error': 'Sign in as a leader to send this.'}), 403
        store = p.get('store')
        if store not in STORES:
            store = None
        if _too_many(client_ip()):
            return jsonify({'error': 'Too many forms from this device. Try again later.'}), 429
        anonymous = bool(meta.get('anonymous')) and values.get(meta['anonymous']) is True
        sub_id = f'{int(time.time() * 1000):x}{secrets.token_hex(3)}'
        stage = meta['stages'][0] if meta.get('stages') else ''
        counts = _keep_files(sub_id, '', (meta.get('files') or {}).get(stage, []), p.get('files'))
        if isinstance(counts, str):
            return jsonify({'error': counts}), 400
        counts, kinds = counts
        record = {
            'id': sub_id, 'formId': form_id, 'version': int(p.get('version') or 1), 'store': store,
            'status': 'open' if meta.get('stages') else 'new',
            'createdAt': int(time.time() * 1000), 'values': values, 'files': counts, 'fileKinds': kinds,
            'anonymous': anonymous, 'submittedBy': None if anonymous else _name(p.get('submittedBy')),
            'lang': 'es' if p.get('lang') == 'es' else 'en',
        }
        if form_id == CERT_FORM:
            record['passed'] = cert_result(values)['passed']
            if record['passed']:
                record['clearedOn'] = _store_day(record['createdAt'])
        u = _user()
        if not anonymous and u.get('name'):
            record['signedIn'] = {'name': u.get('name'), 'role': u.get('role')}
        db.reference(f'{SUBS}/{form_id}/{sub_id}').set(record)
        _changed()
        print(f'[FORMS] {form_id} {sub_id}{" (anonymous)" if anonymous else ""}')
        return jsonify({'success': True, 'id': sub_id})

    @app.route('/api/forms/open/<form_id>', methods=['GET'])
    def forms_open(form_id):
        meta = _meta(form_id) if ID_RE.match(form_id) else None
        if not meta or not meta.get('stages'):
            return jsonify({'error': 'Unknown form'}), 404
        recs = db.reference(f'{SUBS}/{form_id}').get() or {}
        items = [{'id': r['id'], 'store': r.get('store'), 'createdAt': r.get('createdAt'), 'summary': _summary(r, meta)}
                 for r in (recs.values() if isinstance(recs, dict) else []) if isinstance(r, dict) and r.get('status') == 'open']
        items.sort(key=lambda r: r.get('createdAt') or 0, reverse=True)
        resp = jsonify({'items': items[:50]})
        resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.route('/api/forms/<form_id>/<sub_id>/stage/<stage>', methods=['POST'])
    def forms_stage(form_id, sub_id, stage):
        if not _signed_in():
            return jsonify({'error': 'Sign in to send a form.'}), 401
        p = body()
        if p is None:
            return jsonify({'error': 'That is too much to send at once. Try fewer photos.'}), 413
        meta = _meta(form_id) if ID_RE.match(form_id) else None
        if not meta or not meta.get('stages') or stage not in meta['stages'][1:] or not SUB_ID_RE.match(sub_id):
            return jsonify({'error': 'Unknown form'}), 404
        ref = db.reference(f'{SUBS}/{form_id}/{sub_id}')
        rec = ref.get()
        if not isinstance(rec, dict) or rec.get('status') != 'open':
            return jsonify({'error': 'That visit is already closed out.'}), 409
        values = _clean_values(p.get('values'))
        if values is None:
            return jsonify({'error': 'The answers could not be read'}), 400
        if _too_many(client_ip()):
            return jsonify({'error': 'Too many forms from this device. Try again later.'}), 429
        counts = _keep_files(sub_id, f'{stage}__', (meta.get('files') or {}).get(stage, []), p.get('files'))
        if isinstance(counts, str):
            return jsonify({'error': counts}), 400
        counts, kinds = counts
        stages = dict(rec.get('stages') or {})
        stages[stage] = {'values': values, 'files': counts, 'submittedBy': _name(p.get('submittedBy')), 'at': int(time.time() * 1000)}
        # Only what this step changes: a file attached to the visit meanwhile stays.
        ref.update({'stages': stages, 'files': dict(rec.get('files') or {}, **counts),
                    'fileKinds': dict(rec.get('fileKinds') or {}, **kinds), 'status': 'new'})
        _changed()
        return jsonify({'success': True, 'id': sub_id})

    @app.route('/api/forms/submissions', methods=['GET'])
    def forms_submissions():
        if not _inbox_reader():
            return jsonify({'error': 'Directors, managers and the Admin Team only.'}), 403
        want_form = request.args.get('formId') or ''
        want_status = request.args.get('status') or ''
        want_store = request.args.get('store') or ''
        allforms = db.reference(SUBS).get() or {}
        items = []
        for form_id, recs in (allforms.items() if isinstance(allforms, dict) else []):
            meta = _meta(form_id)
            if not meta or not _can_read(meta, form_id) or (want_form and form_id != want_form) or not isinstance(recs, dict):
                continue
            for r in recs.values():
                if not isinstance(r, dict):
                    continue
                if want_status == 'active' and r.get('status') not in ACTIVE:
                    continue
                if want_status and want_status != 'active' and r.get('status') != want_status:
                    continue
                if want_store and r.get('store') != want_store:
                    continue
                item = {k: r.get(k) for k in ('id', 'formId', 'store', 'status', 'createdAt', 'submittedBy', 'anonymous', 'values', 'waitingOn')}
                item['onBoard'] = form_id in BOARD_FORMS
                atts = r.get('attachments') if isinstance(r.get('attachments'), dict) else {}
                item['attachCount'] = sum(1 for a in atts.values() if isinstance(a, dict) and not a.get('removed'))
                items.append(item)
        items.sort(key=lambda r: r.get('createdAt') or 0, reverse=True)
        resp = jsonify({'items': items[:INBOX_LIMIT]})
        resp.headers['Cache-Control'] = 'no-store'
        return resp

    def readable(form_id, sub_id):
        meta = _meta(form_id) if ID_RE.match(form_id) else None
        if not meta or not SUB_ID_RE.match(sub_id):
            return None, None, (jsonify({'error': 'Not found'}), 404)
        if not _can_read(meta, form_id):
            return None, None, (jsonify({'error': 'Not allowed'}), 403)
        rec = db.reference(f'{SUBS}/{form_id}/{sub_id}').get()
        if not isinstance(rec, dict):
            return None, None, (jsonify({'error': 'Not found'}), 404)
        return meta, rec, None

    @app.route('/api/forms/submission/<form_id>/<sub_id>', methods=['GET'])
    def forms_submission(form_id, sub_id):
        _, rec, err = readable(form_id, sub_id)
        if err:
            return err
        if rec.get('status') == 'new':
            # Seen marks itself the first time someone who reads the inbox opens it.
            seen = {'status': 'seen', 'note': '', 'by': _user().get('name') or ('A director' if session.get('director') else 'A manager'),
                    'at': int(time.time() * 1000)}
            history = list(rec.get('history') or [])[-49:] + [seen]
            db.reference(f'{SUBS}/{form_id}/{sub_id}').update({'status': 'seen', 'history': history})
            _changed()
            rec = dict(rec, status='seen', history=history)
        rec = dict(rec, onBoard=form_id in BOARD_FORMS, attachments=_attach_public(rec.get('attachments')),
                   canRemoveFiles=bool(session.get('manager') and session.get('director')))
        if form_id == CERT_FORM:
            rec['cert'] = dict(cert_result(rec.get('values')), needs=[{'key': k, 'label': l} for k, l in CERT_NEEDS],
                               todo=cert_todo(rec) if rec.get('passed') else [], clearedOn=cleared_on(rec))
            if rec.get('passed') and pay_starts:
                v = rec.get('values') if isinstance(rec.get('values'), dict) else {}
                try:
                    rec['cert']['payStarts'] = pay_starts(_name(v.get('employee')), str(v.get('eval_date') or '')) or ''
                except Exception as e:
                    print(f'[FORMS] pay start not read: {type(e).__name__}')
        resp = jsonify(rec)
        resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.route('/api/forms/submission/<form_id>/<sub_id>/status', methods=['POST'])
    def forms_status(form_id, sub_id):
        _, rec, err = readable(form_id, sub_id)
        if err:
            return err
        p = request.get_json(silent=True) or {}
        status = p.get('status')
        if status not in MOVES:
            return jsonify({'error': 'Pick a status'}), 400
        waiting_on = p.get('waitingOn') if status == 'waiting' else None
        if status == 'waiting' and waiting_on not in WAITING_ON:
            return jsonify({'error': 'Say what it is waiting on'}), 400
        by = _name(p.get('by')) or _user().get('name') or ''
        history = list(rec.get('history') or [])[-49:]
        step = {'status': status, 'note': str(p.get('note') or '')[:1000], 'by': by, 'at': int(time.time() * 1000)}
        if waiting_on:
            step['waitingOn'] = waiting_on
        history.append(step)
        db.reference(f'{SUBS}/{form_id}/{sub_id}').update({'status': status, 'history': history, 'waitingOn': waiting_on})
        _changed()
        return jsonify({'success': True})

    @app.route('/api/forms/submission/<form_id>/<sub_id>/todo', methods=['POST'])
    def forms_cert_todo(form_id, sub_id):
        """Tick one of the Admin Team's changes on a passed Certification
        Review; the last one ticked moves it to Done."""
        if form_id != CERT_FORM:
            return jsonify({'error': 'Not found'}), 404
        _, rec, err = readable(form_id, sub_id)
        if err:
            return err
        if not rec.get('passed'):
            return jsonify({'error': 'Only a review that passed has changes to make.'}), 400
        p = request.get_json(silent=True) or {}
        key = p.get('item')
        if key not in [t['key'] for t in cert_todo(rec)]:
            return jsonify({'error': 'Pick a change'}), 400
        by = _name(p.get('by')) or _user().get('name') or ('A director' if session.get('director') else 'A manager')
        now = int(time.time() * 1000)
        todo = dict(rec.get('todo') if isinstance(rec.get('todo'), dict) else {})
        if key == 'level':
            # The approval: every other change first, then their level.
            v = rec.get('values') if isinstance(rec.get('values'), dict) else {}
            name, level = _name(v.get('employee')), v.get('level')
            prev = todo.get('level') if isinstance(todo.get('level'), dict) else {}
            if p.get('done'):
                if not all(t.get('done') for t in cert_todo(rec) if t['key'] in CERT_BEFORE_APPROVAL):
                    return jsonify({'error': 'Raise their pay rate first.'}), 400
                if not name or level not in CERT_LEVELS or not set_level:
                    return jsonify({'error': 'This review names nobody to certify.'}), 400
                was = set_level(name, level)
                todo[key] = {'done': True, 'by': by, 'at': now, 'was': was or ''}
            else:
                if prev.get('done') and set_level and name:
                    set_level(name, prev.get('was') or None)
                todo[key] = {'done': False}
        else:
            approved = (todo.get('level') or {}).get('done')
            if key in CERT_BEFORE_APPROVAL and not p.get('done') and approved:
                return jsonify({'error': 'Take the approval off first.'}), 400
            if key in CERT_AFTER_APPROVAL and p.get('done') and not approved:
                return jsonify({'error': 'Approve it first.'}), 400
            todo[key] = {'done': True, 'by': by, 'at': now} if p.get('done') else {'done': False}
        change = {'todo': todo}
        rec = dict(rec, todo=todo)
        if all(t.get('done') for t in cert_todo(rec)) and rec.get('status') != 'done':
            history = list(rec.get('history') or [])[-49:] + [{'status': 'done', 'note': 'Certification changes made', 'by': by, 'at': now}]
            change.update(status='done', history=history, waitingOn=None)
        elif not all(t.get('done') for t in cert_todo(rec)) and rec.get('status') == 'done':
            history = list(rec.get('history') or [])[-49:] + [{'status': 'in_progress', 'note': 'Certification step taken back', 'by': by, 'at': now}]
            change.update(status='in_progress', history=history)
        db.reference(f'{SUBS}/{form_id}/{sub_id}').update(change)
        _changed()
        return jsonify({'success': True, 'todo': cert_todo(rec), 'status': change.get('status') or rec.get('status')})

    @app.route('/api/forms/board', methods=['GET'])
    def forms_board():
        if not (session.get('manager') or _user().get('name')):
            return jsonify({'error': 'Sign in to see the board.'}), 401
        resp = jsonify({'items': board_items(), 'waitingOn': WAITING_ON, 'doneDays': BOARD_DONE_DAYS})
        resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.route('/api/forms/mine', methods=['GET'])
    def forms_mine():
        name = _user().get('name')
        if not name:
            return jsonify({'error': 'Sign in with your own name to see what you sent.'}), 401
        resp = jsonify({'items': mine_items(name), 'waitingOn': WAITING_ON})
        resp.headers['Cache-Control'] = 'no-store'
        return resp

    def send_file(rec, sub_id, field, i):
        if not re.match(r'^[a-z0-9_]{1,80}$', field) or i >= int((rec.get('files') or {}).get(field) or 0):
            return jsonify({'error': 'Not found'}), 404
        f = db.reference(f'{FILES}/{sub_id}/{field}/{i}').get()
        kind = next((k for k, v in ATTACH_KINDS.items() if isinstance(f, dict) and v[0] == f.get('t')), None)
        if not kind:
            return jsonify({'error': 'Not found'}), 404
        resp = Response(base64.b64decode(f.get('d') or ''), mimetype=f['t'])
        if not ATTACH_KINDS[kind][2] or request.args.get('download') == '1':
            label = re.sub(r'[^A-Za-z0-9]+', ' ', field.split('__')[-1]).strip().title() or 'File'
            resp.headers['Content-Disposition'] = f'attachment; filename="{label} {i + 1}.{ATTACH_KINDS[kind][1][0]}"'
        resp.headers['Cache-Control'] = 'private, no-store'
        resp.headers['X-Content-Type-Options'] = 'nosniff'
        return resp

    @app.route('/api/forms/file/<form_id>/<sub_id>/<field>/<int:i>', methods=['GET'])
    def forms_file(form_id, sub_id, field, i):
        _, rec, err = readable(form_id, sub_id)
        if err:
            return err
        return send_file(rec, sub_id, field, i)

    # ----- one of your own, in full (Tim, Dec 12 2026: on Mine "i would like
    # to be able to click on the ticket and see the full details of it") -----

    def own(form_id, sub_id):
        """A request the person signed in by name sent themselves, else an error.
        Never an anonymous report (it keeps no name), never someone else's."""
        name = ' '.join(str(_user().get('name') or '').lower().split())
        if not name:
            return None, None, (jsonify({'error': 'Sign in with your own name to see what you sent.'}), 401)
        meta = _meta(form_id) if ID_RE.match(form_id) else None
        if not meta or not SUB_ID_RE.match(sub_id):
            return None, None, (jsonify({'error': 'Not found'}), 404)
        rec = db.reference(f'{SUBS}/{form_id}/{sub_id}').get()
        who = ' '.join(str(((rec or {}).get('signedIn') or {}).get('name') or '').lower().split()) if isinstance(rec, dict) else ''
        if not isinstance(rec, dict) or rec.get('anonymous') or who != name:
            return None, None, (jsonify({'error': 'Not found'}), 404)
        return meta, rec, None

    @app.route('/api/forms/mine/<form_id>/<sub_id>', methods=['GET'])
    def forms_mine_one(form_id, sub_id):
        meta, rec, err = own(form_id, sub_id)
        if err:
            return err
        private = bool(meta.get('sensitive'))
        hist = [{'status': x.get('status'), 'waitingOn': x.get('waitingOn') or '', 'by': _first(x.get('by')), 'at': x.get('at'),
                 'note': '' if private else str(x.get('note') or '')}
                for x in (rec.get('history') or []) if isinstance(x, dict)]
        out = {k: rec.get(k) for k in ('id', 'formId', 'store', 'status', 'waitingOn', 'createdAt', 'submittedBy', 'values', 'files', 'fileKinds', 'stages')}
        out.update(formId=form_id, history=hist, onBoard=form_id in BOARD_FORMS)
        resp = jsonify(out)
        resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.route('/api/forms/mine/file/<form_id>/<sub_id>/<field>/<int:i>', methods=['GET'])
    def forms_mine_file(form_id, sub_id, field, i):
        _, rec, err = own(form_id, sub_id)
        if err:
            return err
        return send_file(rec, sub_id, field, i)

    # ----- files added to a ticket (kept for good) -----

    @app.route('/api/forms/submission/<form_id>/<sub_id>/attach', methods=['POST'])
    def forms_attach(form_id, sub_id):
        _, rec, err = readable(form_id, sub_id)
        if err:
            return err
        if (request.content_length or 0) > ATTACH_MAX_BYTES + 256 * 1024:
            return jsonify({'error': 'That file is over 10 MB. Save a smaller copy and try again.'}), 413
        up = request.files.get('file')
        if not up or not up.filename:
            return jsonify({'error': 'Pick a file to attach'}), 400
        raw = up.read(ATTACH_MAX_BYTES + 1)
        if not raw:
            return jsonify({'error': 'That file is empty'}), 400
        if len(raw) > ATTACH_MAX_BYTES:
            return jsonify({'error': 'That file is over 10 MB. Save a smaller copy and try again.'}), 413
        kind = attach_kind(up.filename, raw)
        if not kind:
            return jsonify({'error': 'That kind of file can\'t be attached. Use a PDF, a photo, or a Word, Excel or text file.'}), 400
        atts = rec.get('attachments') if isinstance(rec.get('attachments'), dict) else {}
        if sum(1 for a in atts.values() if isinstance(a, dict) and not a.get('removed')) >= ATTACH_MAX:
            return jsonify({'error': f'This ticket already has {ATTACH_MAX} files.'}), 400
        if _too_many(client_ip()):
            return jsonify({'error': 'Too many uploads from this device. Try again later.'}), 429
        att_id = f'a{int(time.time() * 1000):x}{secrets.token_hex(3)}'
        digest = hashlib.sha256(raw).hexdigest()
        chunks = {f'c{n}': base64.b64encode(raw[i:i + ATTACH_CHUNK]).decode('ascii')
                  for n, i in enumerate(range(0, len(raw), ATTACH_CHUNK))}
        ref = db.reference(f'{ATTACH}/{att_id}')
        try:
            for k, v in chunks.items():
                db.reference(f'{ATTACH}/{att_id}/{k}').set(v)
            # Read it back: the ticket lists the file only once it is really there.
            back = ref.get() or {}
            got = b''.join(base64.b64decode(back.get(f'c{n}') or '') for n in range(len(chunks)))
            if hashlib.sha256(got).hexdigest() != digest:
                raise ValueError('read back did not match')
        except Exception as e:
            print(f'[FORMS] attach {form_id} {sub_id} failed: {e}')
            try:
                ref.delete()
            except Exception:
                pass
            return jsonify({'error': 'The file could not be saved. Try again.'}), 502
        u = _user()
        meta = {'name': attach_name(up.filename, kind), 'kind': kind, 'size': len(raw), 'sha256': digest,
                'chunks': len(chunks), 'at': int(time.time() * 1000),
                'by': _name(u.get('name')) or _name(request.form.get('by')) or ''}
        db.reference(f'{SUBS}/{form_id}/{sub_id}/attachments/{att_id}').set(meta)
        print(f'[FORMS] {form_id} {sub_id} attached {att_id} ({kind}, {len(raw)} bytes)')
        atts = dict(atts, **{att_id: meta})
        return jsonify({'success': True, 'attachment': dict(meta, id=att_id), 'attachments': _attach_public(atts)})

    # A director can take a file off a ticket (Tim, Dec 3 2026: "a director
    # should be able to remove a file but it should have a fail safe to avoid
    # accidental deletions of important data"). The safety net: it is only
    # set aside, never erased. The file stays in Firebase, the ticket keeps a
    # line saying who removed it, when and why, and a director can put it
    # back at any time. A reason is required.
    def _director():
        return bool(session.get('manager') and session.get('director'))

    def _att_ref(form_id, sub_id, att_id):
        _, rec, err = readable(form_id, sub_id)
        if err:
            return None, None, err
        if not _director():
            return None, None, (jsonify({'error': 'Only a director can remove or restore a file.'}), 403)
        atts = rec.get('attachments') if isinstance(rec.get('attachments'), dict) else {}
        if not ATTACH_ID_RE.match(att_id) or not isinstance(atts.get(att_id), dict):
            return None, None, (jsonify({'error': 'Not found'}), 404)
        return db.reference(f'{SUBS}/{form_id}/{sub_id}/attachments/{att_id}'), atts, None

    @app.route('/api/forms/submission/<form_id>/<sub_id>/attachment/<att_id>/remove', methods=['POST'])
    def forms_attach_remove(form_id, sub_id, att_id):
        ref, atts, err = _att_ref(form_id, sub_id, att_id)
        if err:
            return err
        reason = _text((request.get_json(silent=True) or {}).get('reason'), 300)
        if not reason:
            return jsonify({'error': 'Say why it is being removed.'}), 400
        if atts[att_id].get('removed'):
            return jsonify({'error': 'That file was already removed.'}), 409
        removed = {'by': _name(_user().get('name')) or 'Director', 'at': int(time.time() * 1000), 'reason': reason}
        ref.update({'removed': removed})
        atts[att_id] = dict(atts[att_id], removed=removed)
        print(f'[FORMS] {form_id} {sub_id} removed {att_id} (kept): {reason}')
        return jsonify({'success': True, 'attachments': _attach_public(atts)})

    @app.route('/api/forms/submission/<form_id>/<sub_id>/attachment/<att_id>/restore', methods=['POST'])
    def forms_attach_restore(form_id, sub_id, att_id):
        ref, atts, err = _att_ref(form_id, sub_id, att_id)
        if err:
            return err
        old = atts[att_id].get('removed')
        if not old:
            return jsonify({'error': 'That file is not removed.'}), 409
        history = list(atts[att_id].get('removals') or [])[-19:] + [dict(old, restoredBy=_name(_user().get('name')) or 'Director',
                                                                         restoredAt=int(time.time() * 1000))]
        ref.update({'removed': None, 'removals': history})
        atts[att_id] = {k: v for k, v in dict(atts[att_id], removals=history).items() if k != 'removed'}
        print(f'[FORMS] {form_id} {sub_id} restored {att_id}')
        return jsonify({'success': True, 'attachments': _attach_public(atts)})

    @app.route('/api/forms/attachment/<form_id>/<sub_id>/<att_id>', methods=['GET'])
    def forms_attachment(form_id, sub_id, att_id):
        _, rec, err = readable(form_id, sub_id)
        if err:
            return err
        meta = (rec.get('attachments') or {}).get(att_id) if ATTACH_ID_RE.match(att_id) and isinstance(rec.get('attachments'), dict) else None
        if not isinstance(meta, dict) or meta.get('kind') not in ATTACH_KINDS:
            return jsonify({'error': 'Not found'}), 404
        if meta.get('removed') and not (session.get('manager') and session.get('director')):
            return jsonify({'error': 'Not found'}), 404
        stored = db.reference(f'{ATTACH}/{att_id}').get() or {}
        data = b''.join(base64.b64decode(stored.get(f'c{n}') or '') for n in range(int(meta.get('chunks') or 0)))
        if not data:
            return jsonify({'error': 'Not found'}), 404
        mime, _, inline = ATTACH_KINDS[meta['kind']]
        name = meta.get('name') or f'attachment.{ATTACH_KINDS[meta["kind"]][1][0]}'
        from urllib.parse import quote
        ascii_name = re.sub(r'[^A-Za-z0-9 ._()-]+', '_', name)
        resp = Response(data, mimetype=mime)
        resp.headers['Content-Disposition'] = (f'{"inline" if inline and request.args.get("download") != "1" else "attachment"}; '
                                               f'filename="{ascii_name}"; filename*=UTF-8\'\'{quote(name)}')
        resp.headers['Cache-Control'] = 'private, no-store'
        resp.headers['X-Content-Type-Options'] = 'nosniff'
        return resp

    # ----- forms directors add -----

    @app.route('/api/forms/definitions', methods=['GET'])
    def forms_definitions():
        custom = _custom_defs()
        defs = list(custom.values())
        if not session.get('manager'):
            defs = [d for d in defs if not d.get('hidden')]
        # Every form's access, for the Forms tab (what this person can send)
        # and Manage → Forms (`was`: what it was built with).
        access = {}
        for form_id in list(BUILT_IN) + list(custom):
            base = _base_meta(form_id)
            if base:
                access[form_id] = dict(access_of(form_id, base), was=default_access(base, form_id))
        resp = jsonify({'forms': sorted(defs, key=lambda d: d.get('createdAt') or 0), 'access': access,
                        'canChange': bool(session.get('director'))})
        resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.route('/api/forms/definitions', methods=['POST'])
    def forms_definitions_save():
        if not session.get('manager'):
            return jsonify({'error': 'Sign in to Manage to add forms.'}), 403
        d, error = clean_definition(request.get_json(silent=True) or {})
        if error:
            return jsonify({'error': error}), 400
        old = _custom_defs().get(d['id'])
        d['version'] = int((old or {}).get('version') or 0) + 1
        d['createdAt'] = (old or {}).get('createdAt') or int(time.time() * 1000)
        d['updatedAt'] = int(time.time() * 1000)
        d['by'] = _user().get('name') or ''
        db.reference(f'{CUSTOM}/{d["id"]}').set(d)
        return jsonify({'success': True, 'form': d})

    @app.route('/api/forms/access/<form_id>', methods=['POST'])
    def forms_access_save(form_id):
        # Who reads a harassment report is a director's call, never the
        # shared manager PIN's (it could hand itself the reports).
        if not session.get('director'):
            return jsonify({'error': 'Only a director changes who can send and read a form.'}), 403
        base = _base_meta(form_id) if ID_RE.match(form_id) else None
        if not base:
            return jsonify({'error': 'Unknown form'}), 404
        p = request.get_json(silent=True) or {}
        now = access_of(form_id, base)
        send = p.get('send', now['send'])
        read = p.get('read', now['read'])
        if send not in SEND_LEVELS or read not in READ_LEVELS:
            return jsonify({'error': 'Pick who can send it and who reads it.'}), 400
        if now.get('public') and send != 'all':
            return jsonify({'error': 'Applicants send this one at /apply, with no sign-in.'}), 400
        was = default_access(base, form_id)
        ref = db.reference(f'{ACCESS}/{form_id}')
        if {'send': send, 'read': read} == was:
            ref.delete()
        else:
            ref.set({'send': send, 'read': read, 'by': _user().get('name') or '', 'at': int(time.time() * 1000)})
        _access_kept['data'] = None
        _changed()
        print(f'[FORMS] access {form_id}: send {send}, read {read}')
        return jsonify({'success': True, 'access': dict({'send': send, 'read': read, 'was': was}, **({'public': True} if now.get('public') else {}))})


# ----- an added form's definition -----
FIELD_TYPES = ('text', 'textarea', 'number', 'currency', 'date', 'time', 'choice', 'multi', 'yesno', 'photo', 'signature', 'person')
CATEGORIES = ('ops', 'people', 'money', 'safety')
ICONS = ('file', 'clipboard', 'wrench', 'truck', 'receipt', 'dollar', 'users', 'chat', 'calendar', 'shield', 'car', 'bag')

def _text(v, most):
    return re.sub(r'\s+', ' ', str(v or '')).strip()[:most]

def clean_definition(raw):
    """A form from the builder → (definition, None) or (None, error). Only the
    plain parts the engine needs: no code, no HTML, known field types."""
    title = _text(raw.get('title'), 80)
    if not title:
        return None, 'Give the form a title'
    form_id = str(raw.get('id') or '')
    if form_id and (not form_id.startswith('c_') or not ID_RE.match(form_id)):
        return None, 'Unknown form'
    if not form_id:
        slug = re.sub(r'[^a-z0-9]+', '_', title.lower()).strip('_')[:30] or 'form'
        form_id = f'c_{slug}_{secrets.token_hex(2)}'
    if form_id in BUILT_IN:
        return None, 'Unknown form'
    # The store question comes from askStore, not the list.
    fields_in = [f for f in raw.get('fields') or [] if not (isinstance(f, dict) and f.get('type') == 'store')] if isinstance(raw.get('fields'), list) else []
    if not fields_in or len(fields_in) > 40:
        return None, 'Add between 1 and 40 questions'
    fields, seen = [], set()
    for i, f in enumerate(fields_in):
        if not isinstance(f, dict):
            return None, f'Question {i + 1} could not be read'
        ftype = f.get('type')
        label = _text(f.get('label'), 200)
        if ftype not in FIELD_TYPES or not label:
            return None, f'Question {i + 1} needs a question and a kind of answer'
        fid = str(f.get('id') or f'q{i + 1}')
        if not re.match(r'^q[0-9]{1,6}$', fid) or fid in seen:
            fid = f'q{i + 1}'
            while fid in seen:
                fid += '0'
        seen.add(fid)
        out = {'id': fid, 'type': ftype, 'label': label, 'required': bool(f.get('required'))}
        if _text(f.get('label_es'), 200):
            out['label_es'] = _text(f.get('label_es'), 200)
        if _text(f.get('help'), 300):
            out['help'] = _text(f.get('help'), 300)
        if ftype in ('choice', 'multi'):
            opts = [o for o in (f.get('options') or []) if isinstance(o, dict) and _text(o.get('l'), 120)][:30]
            if len(opts) < 2:
                return None, f'Question {i + 1} needs at least two choices'
            out['options'] = [dict({'v': f'o{j + 1}', 'l': _text(o.get('l'), 120)},
                                   **({'l_es': _text(o.get('l_es'), 120)} if _text(o.get('l_es'), 120) else {}))
                              for j, o in enumerate(opts)]
            if ftype == 'choice' and len(opts) > 3:
                out['style'] = 'list'
        if ftype == 'photo':
            out['max'] = 4
        if ftype == 'person':
            out['role'] = 'submitter' if not any(x.get('role') == 'submitter' for x in fields) else None
            out['remember'] = 'name' if out['role'] else None
            out = {k: v for k, v in out.items() if v is not None}
        fields.append(out)
    d = {'id': form_id, 'title': title, 'category': raw.get('category') if raw.get('category') in CATEGORIES else 'ops',
         'icon': raw.get('icon') if raw.get('icon') in ICONS else 'clipboard',
         'audience': 'leaders' if raw.get('audience') == 'leaders' else 'all',
         'sensitive': bool(raw.get('sensitive')), 'hidden': bool(raw.get('hidden')), 'fields': fields}
    for k, most in (('title_es', 80), ('blurb', 140), ('blurb_es', 140)):
        if _text(raw.get(k), most):
            d[k] = _text(raw.get(k), most)
    d['inboxSummary'] = [f['id'] for f in fields if f['type'] not in ('photo', 'signature')][:2]
    d['askStore'] = bool(raw.get('askStore', True))
    if d['askStore']:
        d['fields'] = [{'id': 'store', 'type': 'store', 'label': 'Which store?', 'label_es': '¿Qué restaurante?', 'required': True}] + fields
    return d, None
