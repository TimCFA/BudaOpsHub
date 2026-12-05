"""The numbers a week is built from (Tim, Dec 4 2026: "Build the numbers
first"; phase 3 of the scheduler, part 1 of 2: the automatic draft is the
part after).

The store builds each week from three things the hub now holds beside the
schedule: what each day is forecast to sell, how those sales fall across the
day in 15 minutes, and how many labour hours that pays for. This works a
week's shifts out against them:

  sales       a day's forecast is the Forecast page's own figure (forecast.js),
              sent here by a builder's page, or a figure typed over it for
              this week only. A day that has passed keeps what it was built on.
  the shape   the store's 15-minute sales export, a file a day, catering left
              out: a day is spread on the average of the last SHAPE_WEEKS
              days of its weekday on file. No file for a weekday, no shape:
              nothing here is made up.
  needed      every 15 minutes, a side needs the fewest the floor rules allow
              (schedule_api.floor_need) or more where sales call for it: one
              more person for each of the "People for the sales" rule's
              dollars an hour. The kitchen never needs more than it holds.
  productivity  forecast sales for each labour hour: the paid hours on the
              schedule (each shift's unpaid break off, the Break rule) plus
              the hours set aside for senior leaders, a sixth of them a day.
              By daypart it is the scheduled hours alone.

The rules' numbers are the rules list's (schedule_api.RULES: `prod`,
`sales_need`), so Tim can see and change them. What they flag goes through
schedule_api.check with every other rule.

Storage under sched/, never a saved-state section, so it never touches
/api/state/sync:
  sched/sales15/days/<date>      a day's sales every 15 minutes, as uploaded
  sched/sales15/at               stamped by every change (another server reads again)
  sched/weeks/<monday>/numbers   each day's forecast, last year, and a figure typed over it

  GET  /api/schedule/numbers?week=    what the numbers screen adds: the days of
                                      15-minute sales on file, the weeks before, who is off
  POST /api/schedule/numbers  {week, days: {date: {forecast, lastYear}}, hand: {date: number | null}}
  POST /api/schedule/sales15  {days: [{date, total, catering, first, slots, file}]} | {remove: date}

Sales are the leadership's: every route is the builder's people only
(schedule_api.BUILDERS)."""
import math
import threading
import time
from datetime import date as _date, timedelta

from flask import jsonify, request

import schedule_api as sa
from schedule_api import Refused, Unavailable

# The four Know the Numbers dayparts and when each starts, in minutes
# (know-numbers.js numbersDayparts; the store's own builds use the same
# four). The first takes everything before it, the last everything after.
DAYPARTS = (('Breakfast', 6 * 60), ('Lunch', 10 * 60 + 30), ('Afternoon', 14 * 60), ('Dinner', 17 * 60))
SHAPE_WEEKS = 4            # days of a weekday a shape is averaged over
KEEP_DAYS = 84             # how long a day's 15-minute sales are kept
MAX_FILES = 14             # days of 15-minute sales taken in one go
MAX_SLOTS = 120
MAX_SALES = 500_000        # a day's sales, at most
PAST_WEEKS = 4


def _num(v, top=MAX_SALES):
    """A dollar figure as stored or sent, or None."""
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or not 0 <= v <= top:
        return None
    return round(float(v), 2)


def money(v):
    return f'${v:,.2f}'


def paid_shift(s, brk):
    """A shift's paid minutes: its unpaid break off (`brk` is the Break
    rule's numbers, None while it is switched off)."""
    m = s['end'] - s['start']
    return m - brk['minutes'] if brk and m >= brk['from'] * 60 else m


def clean_day15(raw, today):
    """A day of 15-minute sales as the page read it from the store's export,
    or Refused."""
    if not isinstance(raw, dict):
        raise Refused('That file didn’t come through.')
    iso = sa._iso(raw.get('date'))
    if not iso:
        raise Refused('Which day are these sales from?')
    if iso > today:
        raise Refused(f'{sa._short(iso)} hasn’t happened yet.')
    if _date.fromisoformat(iso).weekday() == 6:
        raise Refused(f'{sa._short(iso)} is a Sunday: the store is closed.')
    first, slots = raw.get('first'), raw.get('slots')
    if isinstance(first, bool) or not isinstance(first, int) or not 0 <= first < 24 * 60 or first % sa.SLOT:
        raise Refused('The times in that file didn’t read.')
    if not isinstance(slots, list) or not 4 <= len(slots) <= MAX_SLOTS:
        raise Refused('That file doesn’t read as a day of 15-minute sales.')
    vals = [_num(v, 50_000) for v in slots]
    if any(v is None for v in vals) or sum(vals) <= 0:
        raise Refused('That file has no sales in it the hub can read.')
    total, catering = _num(raw.get('total')), _num(raw.get('catering'))
    return {'date': iso, 'first': first, 'slots': vals, 'total': total if total is not None else round(sum(vals), 2),
            'catering': catering or 0, 'file': sa._text(raw.get('file'), 120)}


def _day15_ok(rec):
    return (isinstance(rec, dict) and isinstance(rec.get('first'), int) and isinstance(rec.get('slots'), list) and rec['slots']
            and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in rec['slots']) and sum(rec['slots']) > 0)


def shape_of(days15, iso, weeks=SHAPE_WEEKS):
    """How a day's sales fall across its quarter hours: ({minutes: share},
    [the days it came from]), the shares adding up to 1. The average of the
    most recent days of the same weekday on file before it; (None, []) when
    there are none."""
    weekday = _date.fromisoformat(iso).weekday()
    same = sorted((d for d in days15 if d < iso and _date.fromisoformat(d).weekday() == weekday), reverse=True)[:weeks]
    if not same:
        return None, []
    shares = {}
    for d in same:
        rec = days15[d]
        total = sum(rec['slots'])
        for i, v in enumerate(rec['slots']):
            t = rec['first'] + i * sa.SLOT
            shares[t] = shares.get(t, 0) + v / total / len(same)
    return shares, sorted(same)


def _part_of(t):
    """Which daypart the minute `t` is in: its place in DAYPARTS."""
    at = 0
    for i, (_name, start) in enumerate(DAYPARTS):
        if t >= start:
            at = i
    return at


def _part_minutes(s, paid):
    """A shift's paid minutes by daypart: its break comes off every part of
    it alike."""
    out, span = [0.0] * len(DAYPARTS), s['end'] - s['start']
    bounds = [start for _n, start in DAYPARTS[1:]] + [sa.LATEST_END + 1]
    lo = 0
    for i, hi in enumerate(bounds):
        out[i] = max(0, min(s['end'], hi) - max(s['start'], lo)) * paid / span
        lo = hi
    return out


def _stretches(rows):
    """[t, n, need] a slot → [[from, to, n, need]], neighbours alike joined."""
    out = []
    for t, n, need in rows:
        if out and out[-1][1] == t and out[-1][2:] == [n, need]:
            out[-1][1] = t + sa.SLOT
        else:
            out.append([t, t + sa.SLOT, n, need])
    return out


def work(shifts, monday, rules, saved, days15):
    """A week's shifts against its sales: {'view': what the page draws,
    'flags': what the two rules flag (the words schedule_api.check lists)}.
    `saved` is the week's `numbers` record, `days15` the days of 15-minute
    sales on file."""
    days = sa.week_days(monday)
    vals = {r['id']: {v['k']: v['v'] for v in r['vals']} for r in rules}
    on = {r['id'] for r in rules if r['on']}
    closing, brk = vals['close_out'], vals['break'] if 'break' in on else None
    goal, floor, senior = vals['prod']['goal'], vals['prod']['floor'], vals['prod']['senior']
    per = vals['sales_need'] if 'sales_need' in on else None
    senior_day = senior * 60 / len(days)
    saved_days = (saved or {}).get('days') if isinstance((saved or {}).get('days'), dict) else {}
    days15 = {d: rec for d, rec in (days15 or {}).items() if sa._iso(d) and _day15_ok(rec)}
    flags, out_days, out_slots = [], {}, {}
    week = {'sales': 0.0, 'lastYear': 0.0, 'paid': 0, 'days': 0, 'built': 0, 'builtSales': 0.0, 'builtPaid': 0}
    last_year_whole = True

    def rate(sales, minutes):
        return round(sales / (minutes / 60), 2) if sales is not None and minutes > 0 else None

    for d in days:
        weekday = _date.fromisoformat(d).weekday()
        close, cleanup = closing['lateClose' if weekday in (4, 5) else 'close'], closing['cleanup']
        rec = saved_days.get(d) if isinstance(saved_days.get(d), dict) else {}
        forecast, hand, last_year = _num(rec.get('forecast')), _num(rec.get('hand')), _num(rec.get('lastYear'))
        sales = hand if hand is not None else forecast
        todays = [s for s in shifts if s['date'] == d]
        paid = sum(paid_shift(s, brk) for s in todays)
        shares, used = shape_of(days15, d)

        parts = None
        if shares and sales is not None:
            by_part = [0.0] * len(DAYPARTS)
            for t, share in shares.items():
                by_part[_part_of(t)] += share * sales
            minutes = [0.0] * len(DAYPARTS)
            for s in todays:
                for i, m in enumerate(_part_minutes(s, paid_shift(s, brk))):
                    minutes[i] += m
            parts = [{'name': name, 'sales': round(by_part[i], 2), 'minutes': round(minutes[i]), 'prod': rate(by_part[i], minutes[i])}
                     for i, (name, _start) in enumerate(DAYPARTS)]

        times = list(range(sa.FLOOR_FROM, close + cleanup, sa.SLOT))
        slot_sales = [round(shares.get(t, 0) * sales, 2) for t in times] if shares and sales is not None else None
        slots = {'from': sa.FLOOR_FROM, 'close': close, 'sales': slot_sales}
        for side in sa.FLOOR:
            fv, floor_on = vals[f'floor_{side}'], f'floor_{side}' in on
            on_side = [s for s in todays if s['side'] == side]
            fewest, need, have, under = [], [], [], []
            for i, t in enumerate(times):
                low = sa.floor_need(side, fv, weekday, t, close, cleanup) if floor_on else 0
                more = 0
                if per and slot_sales is not None and t < close and per[side] > 0:
                    more = math.ceil(slot_sales[i] * 4 / per[side] - 1e-9)
                    if 'most' in fv:
                        more = min(more, fv['most'])
                n = sa.on_count(on_side, t, fv['trainees'])
                fewest.append(low)
                need.append(max(low, more))
                have.append(n)
                if on_side and low <= n < more:         # under the floor is the floor rule's to flag
                    under.append((t, n, more))
            slots[side] = {'fewest': fewest, 'need': need, 'on': have}
            if under:
                rows = _stretches(under)
                missing = sum((b - a) * (need_ - n) for a, b, n, need_ in rows)
                said = '; '.join(f'{sa.clock(a)}–{sa.clock(b)} {n} of {need_}' for a, b, n, need_ in rows[:6]) + \
                    (f'; and {len(rows) - 6} more' if len(rows) > 6 else '')
                flags.append({'rule': 'sales_need', 'name': '', 'date': d, 'side': side,
                              'title': f"{sa.day_name(d)} · {sa.SIDE_LABEL[side]}",
                              'text': f"The forecast calls for {missing / 60:g} more person-hour{'' if missing == 60 else 's'} than {'is' if missing == 60 else 'are'} on: {said}.",
                              'tag': f'{sa.hours_text(missing)} under', 'under': rows, 'missing': missing})
        out_slots[d] = slots

        prod = rate(sales, paid + senior_day) if paid else None
        room = round(sales / floor * 60 - paid - senior_day) if sales is not None and floor > 0 else None
        if prod is not None and prod < floor:
            flags.append({'rule': 'prod', 'name': '', 'date': d, 'side': '', 'title': f"{sa.day_name(d)} · the day",
                          'text': f"{money(prod)} a labour hour with the senior leaders’ hours. "
                                  f"{-room / 60:.1f} h more than the ${floor:g} floor allows.",
                          'tag': f'Under ${floor:g}'})
        out_days[d] = {'sales': sales, 'forecast': forecast, 'hand': hand, 'lastYear': last_year, 'paid': paid,
                       'prod': prod, 'posted': rate(sales, paid) if paid else None, 'room': room if paid else None,
                       'tone': None if prod is None else 'bad' if prod < floor else 'warn' if prod < goal else 'good',
                       'parts': parts, 'shape': used}
        week['paid'] += paid
        if sales is not None:
            week['sales'] += sales
            week['days'] += 1
            if last_year is None:
                last_year_whole = False
            else:
                week['lastYear'] += last_year
            if paid:
                week['built'] += 1
                week['builtSales'] += sales
                week['builtPaid'] += paid

    n = week['days']
    prod = rate(week['builtSales'], week['builtPaid'] + senior_day * week['built']) if week['built'] else None
    view = {
        'goal': goal, 'floor': floor, 'senior': senior, 'per': per, 'rules': {'prod': 'prod' in on, 'need': 'sales_need' in on},
        'days': out_days, 'slots': out_slots,
        'week': {'sales': round(week['sales'], 2) if n else None, 'days': n,
                 'lastYear': round(week['lastYear'], 2) if n and last_year_whole else None,
                 'paid': week['paid'], 'built': week['built'], 'prod': prod,
                 'posted': rate(week['builtSales'], week['builtPaid']) if week['built'] else None,
                 'tone': None if prod is None else 'bad' if prod < floor else 'warn' if prod < goal else 'good',
                 # the paid hours the schedule can hold, the senior leaders' hours already taken out
                 'hoursGoal': round(week['sales'] / goal - senior * n / len(days), 1) if n and goal > 0 else None,
                 'hoursFloor': round(week['sales'] / floor - senior * n / len(days), 1) if n and floor > 0 else None},
        'parts': [name for name, _start in DAYPARTS],
        'at': (saved or {}).get('at'), 'by': (saved or {}).get('by'),
    }
    return {'view': view, 'flags': flags}


class Shapes:
    """The days of 15-minute sales on file: read whole once and kept; a look
    every SYNC_SECONDS (or one that is forced) reads only the stamp, and the
    days again only when another server changed them."""
    SYNC_SECONDS = 60

    def __init__(self, ref):
        self.ref = ref
        self.lock = threading.RLock()
        self.reset()

    def reset(self):
        self.all, self.at, self.read_at = None, None, 0

    def _get(self, path):
        try:
            return self.ref(f'{sa.ROOT}/sales15/{path}').get()
        except Exception as e:
            print(f'[SCHEDULE] 15-minute sales not read: {type(e).__name__}')
            raise Unavailable()

    def days(self, force=False):
        with self.lock:
            fresh = self.all is not None and time.time() - self.read_at <= self.SYNC_SECONDS
            if fresh and not force:
                return self.all
            try:
                at = self._get('at')
                if self.all is None or at != self.at:
                    raw = self._get('days')
                    self.all = {d: rec for d, rec in (raw.items() if isinstance(raw, dict) else ()) if sa._iso(d) and _day15_ok(rec)}
                    self.at = at
            except Unavailable:
                if self.all is None:
                    raise
            self.read_at = time.time()
            return self.all

    def write(self, updates):
        """{date: a day's record, or None to take it off}."""
        with self.lock:
            have = self.days(force=True)
            at = int(time.time() * 1000)
            try:
                self.ref(f'{sa.ROOT}/sales15').update(dict({f'days/{d}': rec for d, rec in updates.items()}, at=at))
            except Exception as e:
                print(f'[SCHEDULE] 15-minute sales not written: {type(e).__name__}')
                raise Unavailable()
            for d, rec in updates.items():
                if rec is None:
                    have.pop(d, None)
                else:
                    have[d] = rec
            self.at = at
            return have


def register(app, sched, today):
    """Add the numbers to /api/schedule. `sched` is what
    schedule_api.register gave back; `today()` the store's date."""
    store, hooks, who, the_week, view, body = sched['store'], sched['hooks'], sched['who'], sched['the_week'], sched['view'], sched['body']
    shapes = Shapes(store.ref)
    app.extensions['schedule_shapes'] = shapes

    def on_file():
        try:
            return shapes.days()
        except Unavailable:
            return {}

    hooks['numbers'] = lambda shifts, monday, rules, tree: work(shifts, monday, rules, tree.get('numbers') if isinstance(tree, dict) else None, on_file())

    def files():
        return [{'date': d, 'total': rec.get('total'), 'catering': rec.get('catering') or 0, 'file': rec.get('file') or '',
                 'by': rec.get('by') or '', 'at': rec.get('at')} for d, rec in sorted(shapes.days().items(), reverse=True)]

    @app.route('/api/schedule/numbers', methods=['GET', 'POST'])
    def schedule_numbers():
        p = who()
        if request.method == 'GET':
            monday = the_week(request.args.get('week') or sa.monday_of(today()))
            return jsonify({'week': monday, 'files': files(), 'past': past(), 'team': team(monday)})
        b = body()
        monday = the_week(b.get('week'))
        days, now = sa.week_days(monday), today()
        with store.lock:
            tree = store.week(monday, force=True)
            have = ((tree.get('numbers') or {}).get('days') or {}) if isinstance(tree.get('numbers'), dict) else {}
            updates = {}
            sent = b.get('days') if isinstance(b.get('days'), dict) else {}
            for iso in days:
                rec = sent.get(iso)
                if not isinstance(rec, dict):
                    continue
                was = have.get(iso) if isinstance(have.get(iso), dict) else {}
                if iso < now and _num(was.get('forecast')) is not None:
                    continue                    # a day that has passed keeps the forecast it was built on
                for k in ('forecast', 'lastYear'):
                    v = _num(rec.get(k))
                    if v is not None and v != _num(was.get(k)):
                        updates[f'numbers/days/{iso}/{k}'] = v
            typed = b.get('hand') if isinstance(b.get('hand'), dict) else {}
            for iso, v in typed.items():
                if iso not in days:
                    raise Refused('That day isn’t in this week.')
                if iso < now:
                    raise Refused(f'{sa._short(iso)} has passed.')
                if v is not None and _num(v) is None:
                    raise Refused('That figure isn’t one the hub can read.')
                updates[f'numbers/days/{iso}/hand'] = None if v is None else _num(v)
                updates[f'numbers/days/{iso}/handBy'] = None if v is None else p['name']
            if updates:
                at = int(time.time() * 1000)
                updates.update({'numbers/at': at, 'numbers/by': p['name'], 'meta/numbersAt': at})
                store.write(monday, updates)
            return jsonify(dict(view(monday, p), ok=True))

    @app.route('/api/schedule/sales15', methods=['POST'])
    def schedule_sales15():
        p = who()
        b = body()
        now = today()
        updates = {}
        if b.get('remove') is not None:
            iso = sa._iso(b.get('remove'))
            if not iso or iso not in shapes.days(force=True):
                raise Refused('That day isn’t on file.')
            updates[iso] = None
        else:
            sent = b.get('days')
            if not isinstance(sent, list) or not sent or len(sent) > MAX_FILES:
                raise Refused(f'Up to {MAX_FILES} days at a time.')
            at = int(time.time() * 1000)
            for raw in sent:
                rec = clean_day15(raw, now)
                iso = rec.pop('date')
                updates[iso] = dict(rec, by=p['name'], at=at)
            # Older days fall away as newer ones come in.
            cutoff = (_date.fromisoformat(now) - timedelta(days=KEEP_DAYS)).isoformat()
            for d in shapes.days(force=True):
                if d < cutoff and d not in updates:
                    updates[d] = None
        shapes.write(updates)
        print(f"[SCHEDULE] 15-minute sales: {sum(1 for v in updates.values() if v)} kept, {sum(1 for v in updates.values() if v is None)} off")
        return jsonify({'ok': True, 'files': files()})

    def past():
        """The weeks that have ended, newest first: the paid hours that were
        published and the sales each was built on, where the hub holds them."""
        rules = sa.rules_now(store.rest()['rules'])
        brk = next(({v['k']: v['v'] for v in r['vals']} for r in rules if r['id'] == 'break' and r['on']), None)
        this = _date.fromisoformat(sa.monday_of(today()))
        out = []
        for k in range(1, PAST_WEEKS + 1):
            monday = (this - timedelta(days=7 * k)).isoformat()
            days = sa.week_days(monday)
            try:
                tree = store.week(monday)
            except Unavailable:
                tree = {}
            live = sa.shifts_of(tree.get('live'), days)
            saved = ((tree.get('numbers') or {}).get('days') or {}) if isinstance(tree.get('numbers'), dict) else {}
            sales = {}
            for d in days:
                rec = saved.get(d) if isinstance(saved.get(d), dict) else {}
                v = _num(rec.get('hand'))
                v = _num(rec.get('forecast')) if v is None else v
                if v is not None:
                    sales[d] = v
            out.append({'week': monday, 'days': days, 'paid': sum(paid_shift(s, brk) for s in live.values()) if live else None,
                        'sales': sales})
        return out

    def team(monday):
        """Who has approved time off in the week, and how many have their availability on file."""
        try:
            asks = hooks['asks']() if hooks['asks'] else None
        except Unavailable:
            asks = None
        if not asks:
            return None
        days = sa.week_days(monday)
        off = {k: sum(1 for d in days if any(a <= d <= b for a, b in spans)) for k, spans in (asks.get('off') or {}).items()}
        return {'off': sum(1 for n in off.values() if n), 'offDays': sum(off.values()), 'avail': len(asks.get('avail') or {})}

    return {'shapes': shapes}
