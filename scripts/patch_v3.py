# -*- coding: utf-8 -*-
"""Patch v3: add 多学科交叉研究创新大楼 (网安/空天) at NW corner site + forecourt plaza/lawn/trees."""
import json, math, os, sys, io

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.path.join(ROOT, 'public', 'data', 'campus.json')
d = json.load(io.open(PATH, encoding='utf-8'))

CX, CZ, ROT = -519.0, -498.0, -0.06
C, S = math.cos(ROT), math.sin(ROT)

def W(lx, lz):
    return [round(CX + lx * C - lz * S, 2), round(CZ + lx * S + lz * C, 2)]

def rect_ring(lx0, lx1, lz0, lz1):
    return [W(lx0, lz0), W(lx1, lz0), W(lx1, lz1), W(lx0, lz1)]

def to_local(x, z):
    dx, dz = x - CX, z - CZ
    return dx * C + dz * S, -dx * S + dz * C

# remove old GJC entries if re-running
d['buildings'] = [b for b in d['buildings'] if b['id'] not in ('w_gjc01', 'w_gjc02')]
d['labels'] = [l for l in d['labels'] if l.get('id') != 'gjc']
d['plazas'] = [p for p in d.get('plazas', []) if p.get('id') != 'plaza_gjc']
d['greens'] = [g for g in d.get('greens', []) if not str(g.get('id', '')).startswith('gjc_')]

# ---- building record ----
bld = {
    'id': 'w_gjc01',
    'name': '多学科交叉研究创新大楼',
    'alias': '网安学院 · 空天学院',
    'kind': 'academic',
    'style': 'gjc',
    'floors': 10,
    'height': 42.4,
    'area': 30003,
    'landmark': True,
    'custom': True,
    'inside': True,
    'frame': {'cx': CX, 'cz': CZ, 'w': 64.0, 'd': 38.0, 'rot': ROT, 'fill': 1.0},
    'parts': [{'o': rect_ring(-32, 32, -19, 19), 'h': []}],
    'roof': [W(-14, -5), W(-4, -6), W(5, -6), W(15, -5)],
}
d['buildings'].append(bld)

# annex (附属用房 2F 1191 m2)
AX, AZ, AROT = -455.0, -547.0, -0.06
ca, sa = math.cos(AROT), math.sin(AROT)
def WA(lx, lz):
    return [round(AX + lx * ca - lz * sa, 2), round(AZ + lx * sa + lz * ca, 2)]
annex = {
    'id': 'w_gjc02',
    'name': '附属用房',
    'alias': None,
    'kind': 'service',
    'style': 'generic',
    'floors': 2,
    'height': 8.4,
    'area': 1191,
    'landmark': False,
    'custom': False,
    'inside': True,
    'frame': {'cx': AX, 'cz': AZ, 'w': 34.0, 'd': 17.5, 'rot': AROT, 'fill': 1.0},
    'parts': [{'o': [WA(-17, -8.75), WA(17, -8.75), WA(17, 8.75), WA(-17, 8.75)], 'h': []}],
    'roof': [WA(-6, 0), WA(6, 0)],
}
d['buildings'].append(annex)

# ---- label ----
d['labels'].append({'id': 'gjc', 'text': '多学科交叉研究创新大楼', 'x': CX, 'z': CZ, 'y': 46.5, 'kind': 'landmark', 'primary': True, 'maxDist': 2300})

# ---- forecourt plaza (axis style, 4 lamps + 4 benches) ----
plaza = {
    'id': 'plaza_gjc',
    'name': '交叉创新广场',
    'style': 'axis',
    'outer': [W(-33, 19.6), W(33, 19.6), W(33, 43), W(-33, 43)],
    'holes': [],
}
d.setdefault('plazas', []).append(plaza)

# ---- greens ----
greens = d.setdefault('greens', [])
greens.append({'id': 'gjc_lawn_w', 'name': '', 'kind': 'lawn', 'polys': [{'o': rect_ring(-50, -34.2, 18, 52), 'h': []}]})
greens.append({'id': 'gjc_lawn_e', 'name': '', 'kind': 'lawn', 'polys': [{'o': rect_ring(34.2, 50, 18, 52), 'h': []}]})
greens.append({'id': 'gjc_lawn_s', 'name': '', 'kind': 'lawn', 'polys': [{'o': rect_ring(-58, -34.2, 52, 62), 'h': []}, {'o': rect_ring(34.2, 58, 52, 62), 'h': []}]})
greens.append({'id': 'gjc_lawn_n', 'name': '', 'kind': 'lawn', 'polys': [{'o': rect_ring(-60, 60, -46, -22.5), 'h': []}]})

# ---- trees: drop OSM trees inside site, plant new rows ----
def in_site(x, z):
    lx, lz = to_local(x, z)
    if abs(lx) <= 34.5 and -21.5 <= lz <= 46:
        return True
    # annex + surroundings
    dx, dz = x - AX, z - AZ
    lax, laz = dx * ca + dz * sa, -dx * sa + dz * ca
    if abs(lax) <= 20 and abs(laz) <= 12:
        return True
    return False

trees = [t for t in d['trees'] if not in_site(t[0], t[1])]
print('trees removed:', len(d['trees']) - len(trees))

def T(lx, lz, h=1.35, r=3.3, kind=0.55):
    x, z = W(lx, lz)
    return [x, z, 0, h, r, kind]

# row along south edge of forecourt
for i, lx in enumerate([-38, -29, -20, -11, 0, 11, 20, 29, 38]):
    trees.append(T(lx, 48.5 + (1.5 if i % 2 else 0), 1.32 + 0.05 * (i % 3), 3.2 + 0.25 * (i % 3), 0.45 + 0.1 * (i % 3)))
# west / east lawn rows
for lz in [24, 32, 40, 47]:
    trees.append(T(-44, lz, 1.38, 3.5, 0.55))
    trees.append(T(44, lz + 2, 1.34, 3.3, 0.6))
# south lawn flanks
for lx in [-52, -43, 43, 52]:
    trees.append(T(lx, 57, 1.4, 3.6, 0.5))
# north lawn rows behind building
for lx in range(-54, 55, 12):
    trees.append(T(lx, -27, 1.36 + 0.04 * ((lx // 12) % 3), 3.3 + 0.2 * ((lx // 12) % 2), 0.5))
    trees.append(T(lx + 6, -39, 1.44, 3.7, 0.62))

# keep global sort by z for stable rendering order
trees.sort(key=lambda t: (t[1], t[0]))
d['trees'] = trees

# ---- greens sort: keep as is ----
json.dump(d, io.open(PATH, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('building added', bld['frame'], 'ring', bld['parts'][0]['o'])
print('plaza', plaza['outer'])
print('trees total', len(trees))
