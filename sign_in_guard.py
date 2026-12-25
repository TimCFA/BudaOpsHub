"""Who may still try a PIN, and for how long they wait (Tim, Dec 24 2026:
"Are there security protocols built in to prevent hackers from spamming the
pin to hack in", then "Yes, and an ability for a director or admin to excuse
a phones lockout").

The old limits (5 wrong a minute from an address, 30 in ten minutes from
anywhere) still let a patient guesser try about 4,300 PINs a day, and a few
people's typos on the store's wifi could shut everyone out. Now:

- A phone someone has signed in on is known (a signed cookie, app.py
  PHONE_COOKIE): its wrong PINs count against itself and the person who last
  signed in on it, never against the rest of the store.
- Any other phone also counts against its connection and against every new
  phone together, so throwing the cookie away or changing address gains
  nothing.
- Each round of wrong PINs waits longer (WAITS), and there is a most in a day.
  A right PIN starts the rounds again but never clears the day's count, or
  one's own PIN between guesses would be a way round it.
- The manager and director PINs stop being checked sooner (MANAGE_*): one of
  those opens Manage. The answer is the same whether the PIN was right.
- A director or the Admin Team lets one phone try again (`excuse`). It wears
  a short code on its screen, so they pick the right one.

No Flask and no database here: app.py passes in who is asking, and `load` /
`save` for the copy kept across a restart (written only when something locks
or is let go). Addresses are kept as a keyed hash, never as they are.
"""
import hashlib
import threading
import time

DAY = 24 * 3600
WAITS = (60, 300, 1800)          # after each round of wrong PINs; the last one repeats
PHONE = {'step': 5, 'cap': 20}
STORE_DEVICE = {'step': 5, 'cap': 60}      # the counter iPad: many hands
PERSON = {'step': 10, 'cap': 40}           # every phone they last signed in on, together
CONNECTION = {'step': 10, 'cap': 40}       # new phones on one connection
STORE_WIFI = {'step': 20, 'cap': 100}      # a connection someone signed in from lately
TRUSTED_SECONDS = 12 * 3600
EVERYONE_WINDOW, EVERYONE_IN_WINDOW, EVERYONE_CAP = 600, 30, 200   # every new phone, everywhere
MANAGE_PHONE, MANAGE_DEVICE, MANAGE_PERSON, MANAGE_CONNECTION, MANAGE_WIFI, MANAGE_EVERYONE = 10, 20, 20, 10, 20, 50
ALERT_EVERYONE = 50              # wrong PINs on new phones in a day before Needs you says so
ALERT_AGAIN = 20                 # more after it was dismissed
KEEP_PHONES = 300
SHOW_PHONES = 30
CODE_LETTERS = 'ABCDEFGHJKMNPQRTUVWXYZ2346789'   # none that look alike


def code_of(phone_id):
    n = int(hashlib.sha256(('code:' + str(phone_id)).encode()).hexdigest(), 16)
    out = ''
    for _ in range(4):
        n, r = divmod(n, len(CODE_LETTERS))
        out += CODE_LETTERS[r]
    return out


class Guard:
    """`who` in every call: {phone (id or ''), known (person or device key,
    or ''), device (bool), back (it brought its cookie, so it is a real browser
    and not one of a guesser's thousand), conn (hashed address), name, kind}."""

    def __init__(self, load=None, save=None, now=time.time):
        self._load, self._save, self._now = load, save, now
        self._lock = threading.RLock()
        self.reset()

    def reset(self):
        with self._lock:
            self.buckets, self.phones, self.excused, self.good, self.seen = {}, {}, {}, {}, None
            self._loaded, self._load_at = self._load is None, 0

    # ----- the copy kept across a restart -----
    def _ensure(self):
        if self._loaded or self._now() - self._load_at < 30:
            return
        self._load_at = self._now()
        try:
            kept = self._load()
        except Exception as e:
            print(f'[SIGN-IN GUARD] kept copy not read: {type(e).__name__}')
            return
        self._loaded = True
        if not isinstance(kept, dict):
            return
        for k in ('buckets', 'phones', 'excused'):
            part = kept.get(k)
            if isinstance(part, dict):
                for key, v in part.items():
                    getattr(self, k).setdefault(key, v)
        self.seen = self.seen or kept.get('seen')

    def _keep(self):
        if not self._save:
            return
        with self._lock:
            now = self._now()
            for k in [k for k in self.buckets if not self._bucket(k, now)['t']]:
                self.buckets.pop(k, None)
            out = {'buckets': {k: {'t': list(b['t']), 'n': b['n'], 'until': b['until']} for k, b in self.buckets.items()},
                   'phones': {k: dict(v) for k, v in self.phones.items()}, 'excused': dict(self.excused), 'seen': self.seen}
        try:
            self._save(out)
        except Exception as e:
            print(f'[SIGN-IN GUARD] not kept: {type(e).__name__}')

    # ----- counting -----
    def _bucket(self, key, now, make=False):
        """One count. Only a try that counts (`make`) adds one, so a flood of
        blocked tries fills nothing."""
        b = self.buckets.get(key)
        if b is None:
            b = {'t': [], 'n': 0, 'until': 0}
            if make:
                self.buckets[key] = b
        b['t'] = [t for t in b['t'] if now - t < DAY]
        b['n'] = min(b['n'], len(b['t']))
        return b

    def _is_excused(self, who, now):
        return bool(who['phone']) and now - self.excused.get(who['phone'], 0) < DAY

    def _trusted(self, who, now):
        return now - self.good.get(who['conn'], 0) < TRUSTED_SECONDS

    def _keys(self, who, now):
        """[(bucket, rule)] this try counts against; EVERYONE's rule is its own."""
        out = []
        if who['phone']:
            out.append(('p:' + who['phone'], STORE_DEVICE if who['device'] else PHONE))
        if who['known']:
            if not who['device']:
                out.append(('k:' + who['known'], PERSON))
        elif not self._is_excused(who, now):
            # The store's wifi answers for itself: a new hire there isn't held by guessing elsewhere.
            trusted = self._trusted(who, now)
            out.append(('c:' + who['conn'], STORE_WIFI if trusted else CONNECTION))
            if not trusted:
                out.append(('all', None))
        return out

    def _until(self, key, rule, now):
        """When this bucket lets go, or 0."""
        b = self._bucket(key, now)
        if rule is None:
            until = 0
            late = [t for t in b['t'] if now - t < EVERYONE_WINDOW]
            if len(late) >= EVERYONE_IN_WINDOW:
                until = late[-EVERYONE_IN_WINDOW] + EVERYONE_WINDOW
            if len(b['t']) >= EVERYONE_CAP:
                until = max(until, b['t'][-EVERYONE_CAP] + DAY)
            return until if until > now else 0
        until = b['until'] if b['until'] > now else 0
        if len(b['t']) >= rule['cap']:
            until = max(until, b['t'][-rule['cap']] + DAY)
        return until

    def blocked_until(self, who, now=None):
        with self._lock:
            self._ensure()
            now = now or self._now()
            return max([self._until(k, r, now) for k, r in self._keys(who, now)] or [0])

    def _manage_ok(self, who, now):
        n = lambda key: len(self._bucket(key, now)['t'])
        if who['phone'] and n('p:' + who['phone']) >= (MANAGE_DEVICE if who['device'] else MANAGE_PHONE):
            return False
        if who['known']:
            return who['device'] or n('k:' + who['known']) < MANAGE_PERSON
        if self._is_excused(who, now):
            return True
        if self._trusted(who, now):
            return n('c:' + who['conn']) < MANAGE_WIFI
        return n('c:' + who['conn']) < MANAGE_CONNECTION and n('all') < MANAGE_EVERYONE

    def begin(self, who):
        """Before a PIN is looked at. {'until': …} when they have to wait;
        else a try that already counts as wrong (so a hundred sent at once
        are a hundred), given back by `right`."""
        with self._lock:
            self._ensure()
            now = self._now()
            until = self.blocked_until(who, now)
            if until:
                self._note_phone(who, now)
                return {'until': until}
            tried = {'until': 0, 'at': now, 'manage': self._manage_ok(who, now), 'locked': []}
            for key, rule in self._keys(who, now):
                b = self._bucket(key, now, make=True)
                b['t'].append(now)
                b['n'] += 1
                if rule and b['n'] % rule['step'] == 0:
                    b['until'] = now + WAITS[min(b['n'] // rule['step'], len(WAITS)) - 1]
                    tried['locked'].append(key)
                if rule and len(b['t']) == rule['cap'] or not rule and len(b['t']) in (EVERYONE_IN_WINDOW, ALERT_EVERYONE, EVERYONE_CAP):
                    tried['locked'].append(key)
            tried['keys'] = [k for k, _ in self._keys(who, now)]
            return tried

    def right(self, who, tried):
        """The PIN was right: that try doesn't count, and the waits start over."""
        with self._lock:
            now = self._now()
            for key in tried.get('keys') or []:
                b = self._bucket(key, now)
                if tried['at'] in b['t']:
                    b['t'].remove(tried['at'])
                if key != 'all':
                    b['n'] = 0
                    if key in tried['locked']:
                        b['until'] = 0
            self.note_good(who['conn'])
            self.phones.pop(who['phone'], None)

    def wrong(self, who, tried):
        """The PIN was wrong (the try was counted as it began)."""
        with self._lock:
            now = self._now()
            if who['phone'] and (tried.get('locked') or who['phone'] in self.phones):
                self._note_phone(who, now)
        if tried.get('locked'):
            self._keep()

    def note_good(self, conn):
        now = self._now()
        with self._lock:
            if len(self.good) > 5000:
                self.good = {k: t for k, t in self.good.items() if now - t < TRUSTED_SECONDS}
            self.good[conn] = now

    def _note_phone(self, who, now):
        if not who['phone']:
            return
        self.phones[who['phone']] = {'at': now, 'known': who['known'], 'device': bool(who['device']), 'conn': who['conn'], 'back': bool(who.get('back')),
                                     'name': who.get('name') or '', 'kind': who.get('kind') or ''}
        while len(self.phones) > KEEP_PHONES:
            # A phone nobody ever signed in on goes first, so a flood can't push out the team's.
            self.phones.pop(min(self.phones, key=lambda k: (bool(self.phones[k].get('known')), bool(self.phones[k].get('back')), self.phones[k].get('at', 0))))

    # ----- what a director or the Admin Team sees -----
    def locked(self):
        """The phones waiting now: ones someone has signed in on first, then ones that tried more than once, then the latest."""
        with self._lock:
            self._ensure()
            now, out = self._now(), []
            for pid, p in list(self.phones.items()):
                if now - p.get('at', 0) > DAY:
                    self.phones.pop(pid, None)
                    continue
                who = dict(p, phone=pid)
                until = self.blocked_until(who, now)
                if until:
                    out.append({'id': pid, 'code': code_of(pid), 'kind': p.get('kind') or 'Phone', 'name': p.get('name') or '', 'at': int(p['at']),
                                'until': int(until), 'wrong': len(self._bucket('p:' + pid, now)['t']), 'long': until - now > WAITS[1], 'back': bool(p.get('back') or p.get('known'))})
            return sorted(out, key=lambda x: (not x['name'], not x['back'], -x['at']))[:SHOW_PHONES]

    def excuse(self, phone_id):
        """Let one phone try again: its own count starts over, and for a day a
        new phone isn't held by what others did. False when it isn't listed."""
        with self._lock:
            self._ensure()
            p = self.phones.pop(phone_id, None)
            if not p:
                return False
            now = self._now()
            self.buckets.pop('p:' + phone_id, None)
            if p.get('known'):
                self.buckets.pop('k:' + p['known'], None)
            self.excused = {k: t for k, t in self.excused.items() if now - t < DAY}
            self.excused[phone_id] = now
        self._keep()
        return True

    def alert(self):
        """{'n', 'since'} while someone keeps guessing, else None: many wrong
        PINs on new phones today or in one burst, or a person's or a connection's most in a day."""
        with self._lock:
            self._ensure()
            now = self._now()
            times = list(self._bucket('all', now)['t'])
            burst = any(b - a < EVERYONE_WINDOW for a, b in zip(times, times[EVERYONE_IN_WINDOW - 1:]))
            hit = burst or len(times) >= ALERT_EVERYONE
            for key in list(self.buckets):
                rule = PERSON if key.startswith('k:') else CONNECTION if key.startswith('c:') else None
                if not rule:
                    continue
                mine = self._bucket(key, now)['t']
                if len(mine) >= rule['cap']:
                    hit = True
                    if key.startswith('k:'):
                        times += mine
            if not hit:
                return None
            if self.seen and now - self.seen.get('at', 0) < DAY and sum(1 for t in times if t > self.seen['at']) < ALERT_AGAIN:
                return None
            return {'n': len(times), 'since': int(min(times))}

    def dismiss(self):
        with self._lock:
            self.seen = {'at': self._now()}
        self._keep()
