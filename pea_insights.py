"""The story our PEAs tell (Tim, Dec 4 2026: "get rid of the one we made for
now ... replace it with just a way to gain insights on PEA completions and
scores, what is the story the scores are telling us").

Worked out on the server from the same Levelset ratings the PEAs page reads
(app.py /api/pea/board, levelset_sync's 90 days), nothing stored. Each
insight is one plain sentence (`headline`), a line of evidence (`detail`), a
tone (good / bad / info) and the numbers behind it for a small chart.

Two chapters: completions (are PEAs getting done, on whom, where, when) and
scores (where the team is heading, which positions move, what holds a
position back, who is climbing or slipping).

Who sees what follows the page's rules (app.py passes `level`):
  'team'      everyone signed in: the store's and the positions' story, counts
              only, no one named;
  'lead'      Team Leads and up (as Team and Raters, Tim's pick Dec 4 2026):
              also who is waiting longest for a PEA, who climbed or slipped,
              and who gives the PEAs;
  'director'  a manager session (as 'lead' for now: rater calibration went to
              Team Leads and up, Tim's "potentially only seen by team leads
              and directors", Dec 4 2026).
Rater calibration: Team Leads and up, each rater against the rest and one to
one.
A score is a position's average over a person's latest five ratings, its
tier as everywhere in the hub (pea_mine).
"""
from datetime import date, datetime, timedelta

import pea_board
import pea_mine

LEVELS = ('team', 'lead', 'director')
WINDOW = 30                 # "the last 30 days" against the 30 before
STALE_DAYS = 30             # someone rated in 90 days with none in 30 is waiting
MOVE_MIN = 0.15             # a position's average moved this much to count as moving
MOVE_N = 4                  # ratings it needs in each window to count
CAL_GAP = 0.35              # a rater this far from the team on the same positions
CAL_N = 8                   # ... over at least this many PEAs
CAL_STEP = 0.15             # this far either way reads as stricter or more generous
PAIR_DAYS = 14              # two PEAs of one person on one position this close compare
PAIR_N = 3                  # comparisons a one-to-one needs
# Know the Numbers' four dayparts (huddle_api.DAYPARTS), by the minute a PEA
# was entered; before 6:00 counts as the night before's Dinner.
DAYPARTS = (('Breakfast', 6 * 60), ('Lunch', 10 * 60 + 30), ('Afternoon', 14 * 60), ('Dinner', 17 * 60))
WEEKDAYS = ('Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun')
SCOPES = ('all', 'foh', 'boh')
TIER_ORDER = {'notyet': 0, 'rise': 1, 'crushing': 2}


def _day(r):
    return date.fromisoformat(r['at'][:10])


def _minute(r):
    try:
        hh, mm = r['at'][11:16].split(':')
        return int(hh) * 60 + int(mm)
    except (ValueError, IndexError):
        return None


def daypart_of(r):
    m = _minute(r)
    if m is None:
        return None
    name = 'Dinner'
    for label, start in DAYPARTS:
        if m >= start:
            name = label
    return name


def _short(name):
    w = str(name or '').split()
    return f'{w[0]} {w[-1][0]}.' if len(w) > 1 else (w[0] if w else '')


def _pct(a, b):
    return round(a / b * 100) if b else 0


def _scores_as_of(rows, day):
    """{(person, position): (avg, tier)} from each one's latest five up to day."""
    cells = {}
    for r in rows:
        if _day(r) <= day:
            cells.setdefault((r['employee'], r['position']), []).append(r)
    out = {}
    for key, list_ in cells.items():
        list_.sort(key=lambda r: r['at'], reverse=True)
        recent = list_[:pea_mine.RECENT]
        avg = sum(float(r['overall']) for r in recent) / len(recent)
        out[key] = (round(avg, 2), pea_mine.tier_for(avg)[0])
    return out


def _clean(ratings):
    return [r for r in ratings or [] if isinstance(r, dict) and r.get('employee') and r.get('position')
            and isinstance(r.get('overall'), (int, float)) and r.get('at')]


def _scope(rows, scope):
    if scope == 'all':
        return rows
    return [r for r in rows if pea_board.side_of(r['position'], r.get('area')) == scope]


def _card(key, chapter, tone, headline, detail, **evidence):
    return {'key': key, 'chapter': chapter, 'tone': tone, 'headline': headline, 'detail': detail, **evidence}


# ----- Completions -----

def _pace(rows, today):
    """PEAs a day the store was open this month against last month's."""
    first = today.replace(day=1)
    last_first = (first - timedelta(days=1)).replace(day=1)
    last_end = first - timedelta(days=1)
    this_n = sum(1 for r in rows if first <= _day(r) <= today)
    last_n = sum(1 for r in rows if last_first <= _day(r) <= last_end)
    this_days = pea_board.open_days(first, today)
    last_days = pea_board.open_days(last_first, last_end)
    per = this_n / this_days if this_days else 0
    # Levelset's 90 days may start inside last month: count only the days it covers.
    start = min((_day(r) for r in rows), default=today)
    if start > last_first:
        last_days = pea_board.open_days(max(start, last_first), last_end) if start <= last_end else 0
    was = last_n / last_days if last_days else None
    this_monday = today - timedelta(days=today.weekday())
    weeks = []
    for i in range(pea_board.TREND_WEEKS - 1, -1, -1):
        mon = this_monday - timedelta(weeks=i)
        weeks.append({'from': mon.isoformat(), 'n': sum(1 for r in rows if mon <= _day(r) <= mon + timedelta(days=6))})
    month = today.strftime('%B')
    if was is None:
        head, tone = f'{per:.1f} PEAs a day so far in {month}', 'info'
    else:
        change = (per - was) / was * 100 if was else 0
        last_name = last_first.strftime('%B')
        if abs(change) < 5:
            head, tone = f'{per:.1f} PEAs a day in {month}, level with {last_name}', 'info'
        elif change > 0:
            head, tone = f'PEAs are up {round(change)}% on {last_name}: {per:.1f} a day against {was:.1f}', 'good'
        else:
            head, tone = f'PEAs are down {round(-change)}% on {last_name}: {per:.1f} a day against {was:.1f}', 'bad'
    detail = f'{this_n} given in {this_days} day{"" if this_days == 1 else "s"} open this month. The bars are each week, the last 13.'
    return _card('pace', 'completions', tone, head, detail, weeks=weeks, perDay=round(per, 1),
                 lastPerDay=round(was, 1) if was is not None else None)


def _reach(rows, today, level):
    """Who got a PEA in the last 30 days, of everyone rated in the 90."""
    since = today - timedelta(days=STALE_DAYS - 1)
    last = {}
    for r in rows:
        last[r['employee']] = max(last.get(r['employee'], ''), r['at'][:10])
    people = len(last)
    waiting = sorted(((d, who) for who, d in last.items() if date.fromisoformat(d) < since))
    reached = people - len(waiting)
    share = _pct(reached, people)
    tone = 'good' if share >= 85 else 'bad' if share < 65 else 'info'
    if not waiting:
        head = 'Everyone rated lately got a PEA in the last 30 days'
    elif tone == 'bad':
        head = f'{len(waiting)} {"person hasn" if len(waiting) == 1 else "people haven"}’t had a PEA in a month'
    else:
        head = f'{share}% of the team got a PEA in the last 30 days'
    detail = f'{reached} of {people} people rated in the last 90 days got one in the last 30 ({share}%).'
    out = _card('reach', 'completions', tone, head, detail, reached=reached, people=people, waiting=len(waiting))
    if level != 'team' and waiting:
        out['names'] = [{'name': who, 'note': f'last {date.fromisoformat(d):%b} {date.fromisoformat(d).day}',
                         'days': (today - date.fromisoformat(d)).days} for d, who in waiting[:8]]
        out['more'] = max(0, len(waiting) - 8)
    return out


def _where(rows, today):
    """PEAs on each position in the last 30 days, against the people rated there."""
    since = today - timedelta(days=WINDOW - 1)
    counts, people = {}, {}
    for r in rows:
        people.setdefault(r['position'], set()).add(r['employee'])
        if _day(r) >= since:
            counts[r['position']] = counts.get(r['position'], 0) + 1
    rows_ = [{'position': p, 'n': counts.get(p, 0), 'people': len(people[p]),
              'side': pea_board.side_of(p)} for p in sorted(people, key=pea_board._pos_key)
             if pea_board.side_of(p) in ('foh', 'boh')]
    if not rows_:
        return None
    # Per person rated there, so a position few work isn't "behind" for being small.
    for x in rows_:
        x['per'] = round(x['n'] / x['people'], 2) if x['people'] else 0
    busy = max(rows_, key=lambda x: (x['per'], x['n']))
    quiet = min(rows_, key=lambda x: (x['per'], x['n']))
    if busy['position'] == quiet['position']:
        head, tone = f'{busy["position"]} got {busy["n"]} PEAs in 30 days', 'info'
    else:
        head = (f'{quiet["position"]} is the quiet spot: {quiet["n"]} PEA{"" if quiet["n"] == 1 else "s"} in 30 days '
                f'for {quiet["people"]} {"person" if quiet["people"] == 1 else "people"}')
        tone = 'bad' if quiet['per'] < 0.5 else 'info'
    detail = f'Busiest: {busy["position"]}, {busy["n"]} for {busy["people"]} people. Each bar is the last 30 days.'
    return _card('where', 'completions', tone, head, detail, positions=rows_)


def _when(rows, today):
    """When PEAs get entered: by daypart and by day of the week, last 30 days."""
    since = today - timedelta(days=WINDOW - 1)
    recent = [r for r in rows if _day(r) >= since]
    if not recent:
        return None
    parts = {name: 0 for name, _ in DAYPARTS}
    days = [0] * 7
    for r in recent:
        dp = daypart_of(r)
        if dp:
            parts[dp] += 1
        days[_day(r).weekday()] += 1
    n = sum(parts.values()) or 1
    low = min(parts, key=lambda k: parts[k])
    high = max(parts, key=lambda k: parts[k])
    share = _pct(parts[low], n)
    tone = 'bad' if share < 6 else 'info'      # dayparts differ in length and in people: only a near-empty one is a flag
    head = f'{low} gets {share}% of PEAs; {high} gets {_pct(parts[high], n)}%'
    open_days = [i for i in range(7) if i not in pea_board.CLOSED_DAYS]
    best = max(open_days, key=lambda i: days[i])
    worst = min(open_days, key=lambda i: days[i])
    detail = (f'By the time they were entered, last 30 days. Most on {WEEKDAYS[best]} ({days[best]}), '
              f'fewest on {WEEKDAYS[worst]} ({days[worst]}).')
    return _card('when', 'completions', tone, head, detail,
                 dayparts=[{'name': k, 'n': v} for k, v in parts.items()],
                 weekdays=[{'name': WEEKDAYS[i], 'n': days[i]} for i in open_days])


def _givers(rows, today, keep=None):
    """Who gives the PEAs (Team Leads and up): the share the busiest three gave.
    Only raters still on the team (`keep`)."""
    since = today - timedelta(days=WINDOW - 1)
    recent = [r for r in rows if _day(r) >= since and r.get('leader') and (keep is None or r['leader'] in keep)]
    if not recent:
        return None
    by = {}
    for r in recent:
        if r['leader'] == r['employee']:
            continue
        by[r['leader']] = by.get(r['leader'], 0) + 1
    if not by:
        return None
    ranked = sorted(by.items(), key=lambda x: (-x[1], x[0]))
    total = sum(by.values())
    top = ranked[:3]
    share = _pct(sum(n for _, n in top), total)
    tone = 'bad' if share >= 70 and len(ranked) > 4 else 'info'
    head = (f'{len(top)} raters gave {share}% of the last 30 days’ PEAs' if len(ranked) > 3 else
            f'{len(ranked)} rater{"" if len(ranked) == 1 else "s"} gave every PEA in the last 30 days')
    detail = f'{total} PEAs from {len(ranked)} raters. Raters has each one’s quarter.'
    return _card('givers', 'completions', tone, head, detail,
                 raters=[{'name': who, 'n': n} for who, n in ranked[:8]], more=max(0, len(ranked) - 8))


# ----- Scores -----

def _direction(rows, today):
    """The share of scores Crushing It now against 30 days ago, and the month's average."""
    now = _scores_as_of(rows, today)
    then = _scores_as_of(rows, today - timedelta(days=WINDOW))
    share = lambda cells: _pct(sum(1 for _, t in cells.values() if t == 'crushing'), len(cells))
    s_now, s_then = share(now), share(then)
    since = today - timedelta(days=WINDOW - 1)
    before = since - timedelta(days=WINDOW)
    a = [float(r['overall']) for r in rows if _day(r) >= since]
    b = [float(r['overall']) for r in rows if before <= _day(r) < since]
    avg_a = sum(a) / len(a) if a else None
    avg_b = sum(b) / len(b) if b else None
    if not then:
        head, tone = f'{s_now}% of scores are Crushing It', 'info'
    elif s_now - s_then >= 2:
        head, tone = f'Crushing It is up from {s_then}% to {s_now}% of scores in 30 days', 'good'
    elif s_then - s_now >= 2:
        head, tone = f'Crushing It is down from {s_then}% to {s_now}% of scores in 30 days', 'bad'
    else:
        head, tone = f'Crushing It holds at {s_now}% of scores', 'info'
    tiers = {'crushing': 0, 'rise': 0, 'notyet': 0}
    for _, t in now.values():
        tiers[t] += 1
    detail = (f'{len(now)} scores (a person on a position, their latest five). '
              + (f'The average PEA was {avg_a:.2f} in the last 30 days, {avg_b:.2f} the 30 before.' if avg_a and avg_b else ''))
    return _card('direction', 'scores', tone, head, detail.strip(), tiers=tiers, share=s_now, was=s_then if then else None,
                 avg=round(avg_a, 2) if avg_a else None, avgWas=round(avg_b, 2) if avg_b else None)


def _movers(rows, today):
    """Positions whose average PEA moved the most: last 30 days against the 60 before."""
    since = today - timedelta(days=WINDOW - 1)
    a, b = {}, {}
    for r in rows:
        (a if _day(r) >= since else b).setdefault(r['position'], []).append(float(r['overall']))
    moves = []
    for pos in a:
        if len(a[pos]) >= MOVE_N and len(b.get(pos, [])) >= MOVE_N:
            now, was = sum(a[pos]) / len(a[pos]), sum(b[pos]) / len(b[pos])
            moves.append({'position': pos, 'avg': round(now, 2), 'was': round(was, 2), 'move': round(now - was, 2),
                          'n': len(a[pos]), 'side': pea_board.side_of(pos)})
    if not moves:
        return None
    moves.sort(key=lambda m: -abs(m['move']))
    up = [m for m in moves if m['move'] >= MOVE_MIN]
    down = [m for m in moves if m['move'] <= -MOVE_MIN]
    if down and (not up or abs(down[0]['move']) >= up[0]['move']):
        m = down[0]
        head, tone = f'{m["position"]} is slipping: {m["was"]:.2f} to {m["avg"]:.2f}', 'bad'
    elif up:
        m = up[0]
        head, tone = f'{m["position"]} is climbing: {m["was"]:.2f} to {m["avg"]:.2f}', 'good'
    else:
        head, tone = 'Every position is holding steady', 'info'
    parts = []
    if up:
        parts.append('Up: ' + ', '.join(m['position'] for m in up[:4]))
    if down:
        parts.append('Down: ' + ', '.join(m['position'] for m in down[:4]))
    detail = ('. '.join(parts) + '. ' if parts else '') + 'Average PEA in the last 30 days against the 60 before.'
    return _card('movers', 'scores', tone, head, detail, positions=moves[:10])


def _holding_back(rows, today, labels):
    """On each position, the step scored lowest in the last 30 days."""
    since = today - timedelta(days=WINDOW - 1)
    by = {}
    for r in rows:
        if _day(r) >= since and isinstance(r.get('criteria'), list) and len(r['criteria']) == 5:
            by.setdefault(r['position'], []).append(r['criteria'])
    out = []
    for pos, lists in by.items():
        if len(lists) < MOVE_N or pea_board.side_of(pos) not in ('foh', 'boh'):
            continue
        avgs = [sum(float(c[i]) for c in lists) / len(lists) for i in range(5)]
        low = min(range(5), key=lambda i: avgs[i])
        spread = max(avgs) - avgs[low]
        if spread < 0.1:
            continue
        names = labels.get(pos) if isinstance(labels, dict) else None
        step = names[low] if isinstance(names, list) and len(names) > low and names[low] else f'Step {low + 1}'
        out.append({'position': pos, 'step': step, 'avg': round(avgs[low], 2), 'overall': round(sum(avgs) / 5, 2),
                    'gap': round(spread, 2), 'n': len(lists)})
    if not out:
        return None
    out.sort(key=lambda x: (x['avg'], x['position']))
    w = out[0]
    head = f'On {w["position"]}, “{w["step"]}” is what holds the score back ({w["avg"]:.2f})'
    detail = 'The lowest-scored step on each position in the last 30 days: the place to coach first.'
    return _card('holding', 'scores', 'info', head, detail, positions=out[:8])


def _people_moving(rows, today, level):
    """Positions gone green or slipped from green in 30 days; names for Team Leads and up."""
    now = _scores_as_of(rows, today)
    then = _scores_as_of(rows, today - timedelta(days=WINDOW))
    up, down = [], []
    for key, (avg, tier) in now.items():
        was = then.get(key)
        if was and TIER_ORDER[tier] > TIER_ORDER[was[1]]:
            up.append({'name': key[0], 'position': key[1], 'from': was[1], 'to': tier, 'avg': avg})
        elif was and TIER_ORDER[tier] < TIER_ORDER[was[1]]:
            down.append({'name': key[0], 'position': key[1], 'from': was[1], 'to': tier, 'avg': avg})
    new = sum(1 for key in now if key not in then)
    if not up and not down:
        head, tone = 'No one moved up or down a tier in 30 days', 'info'
    elif len(up) >= len(down):
        head, tone = f'{len(up)} score{"" if len(up) == 1 else "s"} moved up a tier in 30 days, {len(down)} moved down', 'good'
    else:
        head, tone = f'{len(down)} score{"" if len(down) == 1 else "s"} moved down a tier in 30 days, {len(up)} moved up', 'bad'
    detail = (f'A tier is Not Yet, On the Rise or Crushing It. {new} score{"" if new == 1 else "s"} are new this month '
              '(someone rated on a position for the first time).')
    out = _card('people', 'scores', tone, head, detail, up=len(up), down=len(down), new=new)
    if level != 'team':
        key = lambda x: (-abs(TIER_ORDER[x['to']] - TIER_ORDER[x['from']]), x['name'])
        out['upNames'] = sorted(up, key=key)[:8]
        out['downNames'] = sorted(down, key=key)[:8]
    return out


def _calibration(rows, today, keep=None):
    """Team Leads and up (Tim, Dec 4 2026: "We want to rate very similarly to
    each other ... one-to-one tracking to see how much variance exists, whether
    being stricter than average or more generous than average"; anyone who
    gives a PEA). Over 90 days, each rater three ways:
      gap      their PEAs against everyone's average on the same positions;
      sameGap  against the other raters' PEAs of the same person on the same
               position within PAIR_DAYS (the fairest test: same person, same
               job, about the same time);
      vs       one to one: against each other rater on the same people, with
               how many PEAs each comparison rests on.
    Self-ratings never count."""
    since = today - timedelta(days=90)
    recent = [r for r in rows if _day(r) >= since and r.get('leader') and r['leader'] != r['employee']]
    pos_avg = {}
    for r in recent:
        pos_avg.setdefault(r['position'], []).append(float(r['overall']))
    pos_avg = {p: sum(v) / len(v) for p, v in pos_avg.items()}
    by, same, pair = {}, {}, {}
    cell = {}
    for r in recent:
        by.setdefault(r['leader'], []).append(float(r['overall']) - pos_avg[r['position']])
        cell.setdefault((r['employee'], r['position']), []).append(r)
    for list_ in cell.values():
        for r in list_:
            d = _day(r)
            near = [o for o in list_ if o['leader'] != r['leader'] and abs((_day(o) - d).days) <= PAIR_DAYS]
            if not near:
                continue
            mine = float(r['overall'])
            same.setdefault(r['leader'], []).append(mine - sum(float(o['overall']) for o in near) / len(near))
            others = {}
            for o in near:
                others.setdefault(o['leader'], []).append(float(o['overall']))
            for who, v in others.items():
                pair.setdefault((r['leader'], who), []).append(mine - sum(v) / len(v))
    # One to one both ways, so A against B is always minus B against A.
    both = {}
    for (a, b), v in pair.items():
        both.setdefault((a, b), []).extend(v)
        both.setdefault((b, a), []).extend(-x for x in v)
    pair = both
    out = []
    for who, gaps in by.items():
        if len(gaps) < CAL_N:
            continue
        g = sum(gaps) / len(gaps)
        s = same.get(who, [])
        sg = sum(s) / len(s) if len(s) >= PAIR_N else None
        lean = sg if sg is not None else g
        vs = [{'name': b, 'gap': round(sum(v) / len(v), 2), 'n': len(v)}
              for (a, b), v in pair.items() if a == who and len(v) >= PAIR_N]
        vs.sort(key=lambda x: (-abs(x['gap']), x['name']))
        out.append({'name': who, 'gap': round(g, 2), 'n': len(gaps),
                    'sameGap': round(sg, 2) if sg is not None else None, 'sameN': len(s),
                    'lean': 'generous' if lean >= CAL_STEP else 'strict' if lean <= -CAL_STEP else 'even',
                    'vs': vs[:8]})
    # Everyone's PEAs set the averages; only raters on the team are listed
    # (Tim, Dec 7 2026).
    if keep is not None:
        out = [dict(x, vs=[v for v in x['vs'] if v['name'] in keep]) for x in out if x['name'] in keep]
        pair = {k: v for k, v in pair.items() if k[0] in keep and k[1] in keep}
    if not out:
        return None
    key = lambda x: x['sameGap'] if x['sameGap'] is not None else x['gap']
    out.sort(key=lambda x: (-key(x), x['name']))
    far = sorted((x for x in out if abs(key(x)) >= CAL_GAP), key=lambda x: -abs(key(x)))
    spread = round(key(out[0]) - key(out[-1]), 2)
    if far:
        x = far[0]
        way = 'higher: more generous' if key(x) > 0 else 'lower: stricter'
        head = f'{_short(x["name"])} rates {abs(key(x)):.2f} points {way} than the other raters'
        tone = 'bad'
    elif len(out) > 1:
        head, tone = f'Raters are within {spread:.2f} points of each other', 'good'
    else:
        head, tone = f'{_short(out[0]["name"])} is the only rater with {CAL_N} PEAs or more', 'info'
    gen = sum(1 for x in out if x['lean'] == 'generous')
    strict = sum(1 for x in out if x['lean'] == 'strict')
    detail = (f'{len(out)} raters with {CAL_N} PEAs or more in 90 days: {strict} stricter than the rest, '
              f'{gen} more generous, {len(out) - gen - strict} in step. Each is measured on the same person and '
              f'position, rated by someone else within {PAIR_DAYS} days, where there are {PAIR_N} or more of those; '
              'else on the same positions. Tap a rater to see them one to one.')
    pairs = []
    for (a, b), v in pair.items():
        g = sum(v) / len(v) if v else 0
        if g > 0 or (g == 0 and a < b):    # each pair once, the higher rater first
            if len(v) >= PAIR_N:
                pairs.append({'a': a, 'b': b, 'gap': round(g, 2), 'n': len(v)})
    pairs.sort(key=lambda x: -abs(x['gap']))
    return _card('calibration', 'scores', tone, head, detail, raters=out, spread=spread, pairs=pairs[:5])


def story(ratings, today=None, level='team', labels=None, team=None):
    """{scope: {'cards': [...], 'summary': [...]}} for 'all', 'foh' and 'boh'.
    `team` (pea_mine.on_team) is the Levelset names of the people on the team
    today (Tim, Dec 7 2026: only active team members). The cards about people
    (who is waiting, positions, scores, who moved, who gives the PEAs, the
    raters) read only theirs; the PEAs given (pace, when) count every one.
    None: everyone."""
    today = today or date.today()
    level = level if level in LEVELS else 'team'
    rows = _clean(ratings)
    out = {}
    for scope in SCOPES:
        here = _scope(rows, scope)
        if not here:
            out[scope] = {'cards': [], 'summary': [], 'ratings': 0}
            continue
        ours = here if team is None else [r for r in here if r['employee'] in team]
        cards = [_pace(here, today)]
        if ours:
            cards += [_reach(ours, today, level), _where(ours, today)]
        cards.append(_when(here, today))
        if level != 'team':
            cards.append(_givers(here, today, team))
        if ours:
            cards += [_direction(ours, today), _movers(ours, today), _holding_back(ours, today, labels or {}),
                      _people_moving(ours, today, level)]
        if level != 'team':
            cards.append(_calibration(here, today, team))
        cards = [c for c in cards if c]
        # The one-glance summary: what needs someone first, then what is going well.
        # Up to two that need someone, then what is going well, then the rest.
        bad = [c for c in cards if c['tone'] == 'bad']
        rest = [c for c in cards if c['tone'] == 'good'] + bad[2:] + [c for c in cards if c['tone'] == 'info']
        summary = [{'key': c['key'], 'tone': c['tone'], 'text': c['headline']} for c in (bad[:2] + rest)[:3]]
        out[scope] = {'cards': cards, 'summary': summary, 'ratings': len(here)}
    return out
