"""Change-based saves: apply a page's list of changes to the latest saved data.

A page sends what it changed, not its whole copy, so two people saving the
same section at once both keep their changes. static/js/state-patch.js makes
these changes (stateDiff) and applies them the same way (stateApplyOps);
tests/test_patch.py runs both on the same cases.

A change is one of:
  {"o": "set", "p": [key, ...], "v": value}   set the value at a path
  {"o": "del", "p": [key, ...]}               remove the key at a path
  {"o": "arr", "p": [key, ...],               change a list item by item:
   "rm":  [{"v": item, "n": count}],            keep at most n copies of item
   "add": [{"v": item, "n": count,              have at least n copies of item,
            "i": index, "end": bool,            inserted at index i (or at the end);
            "rep": bool}]}                      rep: an edited record, which replaces
                                                the copy with its id that's there now

Counts make every change safe to apply twice: a retried save can't log the
same waste entry again. Paths go through objects only; list items are whole
values, matched by content.
"""
from collections import Counter
import copy
import json

MAX_PATH_DEPTH = 24

# Keys saved whole, never change by change (static/js/state-patch.js
# STATE_WHOLE_KEYS): their lists point into each other by position
# (peaRatings rows hold the index of a name, role and position), so two
# pages' item-by-item changes merged into rows pointing at the wrong people
# (Nov 2026). A change inside one (a page on older code) is dropped by app.py
# and the page gets the section back.
WHOLE_KEYS = ('peaRatings',)


def inside_whole_key(op):
    """True for a change to part of a key that is only ever saved whole."""
    return op['p'][0] in WHOLE_KEYS and len(op['p']) > 1


class PatchError(ValueError):
    pass


def canon(value):
    """One string per value, whatever the key order (for matching list items)."""
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False)


def check_ops(ops):
    """Raise PatchError unless ops is a well-formed list of changes."""
    if not isinstance(ops, list):
        raise PatchError('Changes must be a list')
    for op in ops:
        if not isinstance(op, dict) or op.get('o') not in ('set', 'del', 'arr'):
            raise PatchError('Unknown change')
        path = op.get('p')
        if (not isinstance(path, list) or not path or len(path) > MAX_PATH_DEPTH
                or not all(isinstance(k, str) for k in path)):
            raise PatchError('Bad change path')
        if op['o'] == 'set' and 'v' not in op:
            raise PatchError('A set needs a value')
        if op['o'] == 'arr':
            for part, needs_index in (('rm', False), ('add', True)):
                items = op.get(part, [])
                if not isinstance(items, list):
                    raise PatchError('Bad list change')
                for item in items:
                    if not isinstance(item, dict) or 'v' not in item:
                        raise PatchError('Bad list change')
                    n = item.get('n')
                    if not isinstance(n, int) or isinstance(n, bool) or n < 0:
                        raise PatchError('Bad list change')
                    if needs_index:
                        i = item.get('i')
                        if not isinstance(i, int) or isinstance(i, bool) or i < 0:
                            raise PatchError('Bad list change')


def _parent(root, path, create):
    """The object holding path[-1], or None if it isn't there (and not creating)."""
    node = root
    for key in path[:-1]:
        child = node.get(key)
        if not isinstance(child, dict):
            if not create:
                return None
            child = {}
            node[key] = child
        node = child
    return node


def apply_list(current, rm, add):
    out = list(current) if isinstance(current, list) else []
    keys = [canon(v) for v in out]
    counts = Counter(keys)
    for item in rm:
        c = canon(item['v'])
        while counts[c] > item['n']:
            at = keys.index(c)        # first copy (the page expects the same)
            del out[at]
            del keys[at]
            counts[c] -= 1
    add_keys = {canon(a['v']) for a in add}
    for item in sorted(add, key=lambda a: a['i']):
        c = canon(item['v'])
        if counts[c] >= item['n']:
            continue
        # An edit of a record: replace whatever version of it is there now,
        # so two people editing it at once leave one copy.
        if item.get('rep'):
            ident = _identity(item['v'])
            j = next((x for x, v in enumerate(out) if _identity(v) == ident and keys[x] not in add_keys), None)
            if j is not None:
                counts[keys[j]] -= 1
                out[j] = copy.deepcopy(item['v'])
                keys[j] = c
                counts[c] += 1
                continue
        at = len(out) if item.get('end') else min(item['i'], len(out))
        out.insert(at, copy.deepcopy(item['v']))
        keys.insert(at, c)
        counts[c] += 1
    return out


def apply_ops(section, ops):
    """A new dict: section with the changes applied (section is not modified)."""
    out = copy.deepcopy(section) if isinstance(section, dict) else {}
    for op in ops:
        path = op['p']
        if op['o'] == 'set':
            _parent(out, path, True)[path[-1]] = copy.deepcopy(op['v'])
        elif op['o'] == 'del':
            parent = _parent(out, path, False)
            if parent is not None:
                parent.pop(path[-1], None)
        else:
            parent = _parent(out, path, True)
            parent[path[-1]] = apply_list(parent.get(path[-1]), op.get('rm', []), op.get('add', []))
    return out


def _identity(item):
    """A record's stable id (products and prep entries have 'id', CEM entries
    'key', waste entries 'ts'), or None for plain values."""
    if isinstance(item, dict):
        for field in ('id', 'key', 'ts'):
            if item.get(field) not in (None, ''):
                return f'{field}:{canon(item[field])}'
    return None


def union_merge(stored, incoming):
    """What a page running old code (from before change-based saves) is
    allowed to do to the saved data: add, never remove or overwrite. Keys and
    list items it has that aren't saved are added; anything already saved —
    a value, a record with the same id — stays as saved. Returns a new value."""
    if isinstance(stored, dict) and isinstance(incoming, dict):
        out = copy.deepcopy(stored)
        for k, v in incoming.items():
            out[k] = union_merge(stored[k], v) if k in stored else copy.deepcopy(v)
        return out
    if isinstance(stored, list) and isinstance(incoming, list):
        out = copy.deepcopy(stored)
        ids = {_identity(x) for x in stored} - {None}
        plain = Counter(canon(x) for x in stored if _identity(x) is None)
        for item in incoming:
            ident = _identity(item)
            if ident is not None:
                if ident in ids:
                    continue
                ids.add(ident)
            else:
                c = canon(item)
                if plain[c] > 0:
                    plain[c] -= 1
                    continue
            out.append(copy.deepcopy(item))
        return out
    return copy.deepcopy(stored)


# ----- A whole PEA save from a page that hadn't seen the latest -----
# A whole value replaces what's saved, so a page holding an older copy
# (Tim's iPhone, open since yesterday, syncing Levelset when Manage opens)
# used to put its copy over ratings another device had added since: the
# ones restored from the backup or read from a PDF, which Levelset's 90 days
# never send again. So Manage offered "Restore these" again and again
# (Dec 2026). Now the ratings the server holds and the page doesn't are kept,
# unless the page itself took them out (`gone`: the rows its last copy from
# the server had and it no longer has; 'all' for Clear all).

def _pea_records(p):
    """[(key, record)] for each readable row of a peaRatings value, where a
    record is (at, employee, role, leader, position, criteria, overall) and
    the key is one string for (at, employee, leader, position, criteria)."""
    if not isinstance(p, dict):
        return []
    names, roles, positions = (p.get(k) if isinstance(p.get(k), list) else [] for k in ('names', 'roles', 'positions'))

    def at(lst, i):
        return lst[i] if isinstance(i, int) and not isinstance(i, bool) and 0 <= i < len(lst) else None
    out = []
    for r in p.get('rows') if isinstance(p.get('rows'), list) else []:
        if not isinstance(r, list) or len(r) < 11 or not isinstance(r[0], str):
            continue
        emp, pos = at(names, r[1]), at(positions, r[4])
        if not emp or not pos:
            continue
        rec = (r[0], emp, at(roles, r[2]) or '', at(names, r[3]) or '', pos, list(r[5:10]), r[10])
        out.append((pea_row_key(rec[0], rec[1], rec[3], rec[4], rec[5]), rec))
    return out


def pea_row_key(at, employee, leader, position, criteria):
    return canon([at, employee, leader or '', position, list(criteria)])


def _merge_ranges(a, b):
    spans = sorted([s for s in list(a or []) + list(b or [])
                    if isinstance(s, list) and len(s) == 2 and all(isinstance(x, str) for x in s)])
    out = []
    for s, e in spans:
        if out and s <= out[-1][1]:
            out[-1][1] = max(out[-1][1], e)
        else:
            out.append([s, e])
    return out


def merge_whole_pea(saved, mine, gone):
    """The peaRatings to keep when a page sends its whole copy: the page's,
    plus every rating the server holds that the page doesn't have and
    didn't take out itself. `gone` is a list of [at, employee, leader,
    position, criteria] the page removed, or 'all'."""
    if gone == 'all' or not isinstance(saved, dict) or not isinstance(mine, dict):
        return mine
    taken_out = set()
    for g in gone if isinstance(gone, list) else []:
        if isinstance(g, list) and len(g) == 5:
            taken_out.add(pea_row_key(*g))
    have = {k for k, _ in _pea_records(mine)}
    extra = [rec for k, rec in _pea_records(saved) if k not in have and k not in taken_out]
    if not extra:
        return mine
    out = copy.deepcopy(mine)
    for k in ('names', 'roles', 'positions', 'rows', 'uploads'):
        if not isinstance(out.get(k), list):
            out[k] = []
    index = {k: {v: i for i, v in enumerate(out[k])} for k in ('names', 'roles', 'positions')}

    def idx(k, v):
        if v not in index[k]:
            index[k][v] = len(out[k])
            out[k].append(v)
        return index[k][v]
    for at, emp, role, leader, pos, crit, overall in extra:
        out['rows'].append([at, idx('names', emp), idx('roles', role), idx('names', leader), idx('positions', pos), *crit, overall])
    out['rows'].sort(key=lambda r: r[0] if isinstance(r, list) and r and isinstance(r[0], str) else '')
    # The upload log (when Levelset last synced) and what the reports covered.
    known = {u.get('at') for u in out['uploads'] if isinstance(u, dict)}
    more = [u for u in saved.get('uploads') or [] if isinstance(u, dict) and u.get('at') not in known]
    if more:
        out['uploads'] = sorted(out['uploads'] + more, key=lambda u: str(u.get('at') or ''))[-10:]
    cov_mine = out.get('coverage') if isinstance(out.get('coverage'), dict) else {}
    cov_saved = saved.get('coverage') if isinstance(saved.get('coverage'), dict) else {}
    if cov_saved:
        out['coverage'] = {a: _merge_ranges(cov_mine.get(a), cov_saved.get(a)) for a in set(cov_mine) | set(cov_saved)}
    labels = saved.get('labels') if isinstance(saved.get('labels'), dict) else {}
    if labels:
        out['labels'] = {**labels, **(out.get('labels') if isinstance(out.get('labels'), dict) else {})}
    return out


def keep_others_pea(ops, section):
    """Each whole peaRatings save in ops, with the ratings the server holds
    and the page lacks kept (merge_whole_pea). Returns (ops, changed):
    changed when a save got more than the page sent, so the page is sent
    the section back."""
    saved = (section or {}).get('peaRatings') if isinstance(section, dict) else None
    changed, out = False, []
    for op in ops:
        if op.get('o') == 'set' and op.get('p') == ['peaRatings'] and isinstance(saved, dict):
            v = merge_whole_pea(saved, op.get('v'), op.get('gone'))
            if v is not op.get('v'):
                op, changed = dict(op, v=v), True
        out.append(op)
    return out, changed
