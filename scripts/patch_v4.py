# -*- coding: utf-8 -*-
"""Patch v4: cut a real water bay around the 水上报告厅 pavilion.

Edits the lake hole rings (grounds.campus / grounds.base), the bank strip ring
(grounds.banks[3] outer + inner hole) and the lake map outline (waterAreas)
so the reflective Water plane wraps the pavilion's lake-facing sides.
"""
import json, math, os, io

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.path.join(ROOT, 'public', 'data', 'campus.json')
d = json.load(io.open(PATH, encoding='utf-8'))

Pv = d['pavilion']
CX, CZ, A = Pv['cx'], Pv['cz'], Pv['angle']
ca, sa = math.cos(A), math.sin(A)

def pv2w(lx, lz):
    return [round(CX + lx * ca + lz * sa, 2), round(CZ - lx * sa + lz * ca, 2)]

def w2pv(x, z):
    dx, dz = x - CX, z - CZ
    return dx * ca - dz * sa, dx * sa + dz * ca

def find_idx(ring, lx, lz, tol=0.45):
    for i, p in enumerate(ring):
        a, b = w2pv(p[0], p[1])
        if math.hypot(a - lx, b - lz) <= tol:
            return i
    return None

def replace_chain(ring, start_l, end_l, new_local, label):
    """Replace ring[i0:i1] (i0 = point start_l, i1 = point end_l, exclusive) with new_local."""
    i0 = find_idx(ring, *start_l)
    i1 = find_idx(ring, *end_l)
    if i0 is None or i1 is None:
        print(f'  [{label}] anchor missing: start={i0} end={i1} -> skipped')
        return False
    if i0 >= i1:
        print(f'  [{label}] anchors out of order: {i0} >= {i1} -> skipped')
        return False
    neww = [pv2w(*p) for p in new_local]
    ring[i0:i1] = neww
    print(f'  [{label}] replaced {i1 - i0} pts ({i0}..{i1 - 1}) with {len(neww)} pts')
    return True

# ---- new shoreline (outer, E -> W in the hole ring order) ----
A_CHAIN = [
    (16.6, -2.2), (13.5, -5.0), (13.5, -15.4), (11.2, -17.5), (-1.0, -18.0),
    (-13.6, -15.4), (-13.8, -6.6), (-16.4, -5.2), (-21.2, -8.6), (-23.6, -14.2),
]
# ---- inner water outline (inset ~0.6 m, E -> W) ----
C_CHAIN = [
    (16.0, -3.0), (12.85, -5.4), (12.85, -15.0), (10.7, -16.85), (-0.9, -17.35),
    (-12.95, -14.85), (-13.15, -6.9), (-15.9, -5.75), (-20.3, -8.9), (-22.6, -14.4),
    (-24.2, -17.4),
]

hole = d['grounds']['campus'][0]['h'][3]
if find_idx(hole, *A_CHAIN[0]) is not None:
    print('already patched (bay vertex present) - nothing to do')
else:
    # 1) lake holes in campus & base ground layers: 96 (5.5,-11) .. 102 (-24.6,-17.9)
    replace_chain(d['grounds']['campus'][0]['h'][3], (5.5, -11.0), (-24.6, -17.9), A_CHAIN, 'campus hole')
    replace_chain(d['grounds']['base'][0]['h'][3], (5.5, -11.0), (-24.6, -17.9), A_CHAIN, 'base hole')
    # 2) bank outer ring: 110 (-21.7,-21) .. 117 (78.8,0.9) -> reversed A
    replace_chain(d['grounds']['banks'][3]['o'], (-21.7, -21.0), (78.8, 0.9), list(reversed(A_CHAIN)), 'bank outer')
    # 3) bank inner hole: 72 (6.6,-14.3) .. 81 (-26.2,-21.1) -> C
    replace_chain(d['grounds']['banks'][3]['h'][0], (6.6, -14.3), (-26.2, -21.1), C_CHAIN, 'bank inner')
    # 4) lake map outline: 131 (-26.2,-21.1) .. 140 (82.8,-2.2) -> reversed C
    lake = d['waterAreas'][0]['polys'][0]['o']
    replace_chain(lake, (-26.2, -21.1), (82.8, -2.2), list(reversed(C_CHAIN)), 'lake outline')

    # 5) remove trees standing in the new water bay
    def pip(x, z, ring):
        c = False; n = len(ring)
        for i in range(n):
            x1, z1 = ring[i]; x2, z2 = ring[(i + 1) % n]
            if (z1 > z) != (z2 > z) and x < (x2 - x1) * (z - z1) / (z2 - z1) + x1:
                c = not c
        return c

    bay_c = [[pv2w(*p)[0], pv2w(*p)[1]] for p in C_CHAIN]
    # close the inner outline loosely on the lake side for containment tests
    bay_poly_w = bay_c
    kept, removed = [], []
    for t in d['trees']:
        lx, lz = w2pv(t[0], t[1])
        if pip(t[0], t[1], bay_poly_w) or (abs(lx) <= 13.6 and -17.9 <= lz <= 1.0) or (abs(lx) <= 17.5 and -17.9 <= lz <= -2.2):
            removed.append((round(lx, 1), round(lz, 1)))
        else:
            kept.append(t)
    d['trees'] = kept
    print('trees removed:', removed, 'total now', len(kept))


# ---- validation ----
def seg_int(p1, p2, p3, p4):
    def ccw(a, b, c):
        return (c[1] - a[1]) * (b[0] - a[0]) > (b[1] - a[1]) * (c[0] - a[0])
    return ccw(p1, p3, p4) != ccw(p2, p3, p4) and ccw(p1, p2, p3) != ccw(p1, p2, p4)

def self_intersections(ring, label):
    n = len(ring); bad = 0
    for i in range(n):
        a, b = ring[i], ring[(i + 1) % n]
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            c, e = ring[j], ring[(j + 1) % n]
            if seg_int(a, b, c, e):
                bad += 1
    print(f'  self-intersections [{label}]: {bad}')

def pip_local(lx, lz, ring):
    c = False; n = len(ring)
    for i in range(n):
        x1, z1 = ring[i]; x2, z2 = ring[(i + 1) % n]
        if (z1 > lz) != (z2 > lz) and lx < (x2 - x1) * (lz - z1) / (z2 - z1) + x1:
            c = not c
    return c

hole = d['grounds']['campus'][0]['h'][3]
lake = d['waterAreas'][0]['polys'][0]['o']
bi = d['grounds']['banks'][3]['h'][0]
bo = d['grounds']['banks'][3]['o']
for name, ring in [('campus hole', hole), ('bank outer', bo), ('bank inner', bi), ('lake outline', lake)]:
    self_intersections(ring, name)

# every C point must lie inside the new shoreline polygon (A ring)
inside = [pip_local(lx, lz, [(w2pv(*p)) for p in hole]) for lx, lz in C_CHAIN]
print('  inner chain points inside outer hole:', sum(inside), '/', len(inside))
# neighbors: outer hole contains bank inner pts?
ok_bi = sum(1 for p in bi if pip_local(*w2pv(p[0], p[1]), [w2pv(*q) for q in hole]))
print('  bank inner pts inside lake hole:', ok_bi, '/', len(bi), '(rest on islands/other bays)')
print('  ring sizes: hole', len(hole), 'base hole', len(d['grounds']['base'][0]['h'][3]), 'bank outer', len(bo), 'bank inner', len(bi), 'lake', len(lake))

json.dump(d, io.open(PATH, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('bay world pts:', [pv2w(*p) for p in A_CHAIN])
print('saved', PATH)
