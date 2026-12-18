# -*- coding: utf-8 -*-
"""Build local-coordinate campus dataset for the Jiang'an Campus 3D scene.

Sources:
  - reference/overpass.json  (OpenStreetMap via Overpass API, ODbL)
  - reference/nominatim.json (campus boundary)
  - reference/extras.json    (Qingchun square, Long Bridge, gates)
  - reference/naming.pdf     (official building/road naming list)
"""
import hashlib
import json
import math
import os
import random
import sys
import time

from shapely import affinity
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import substring, unary_union
from shapely.prepared import prep

sys.stdout.reconfigure(encoding='utf-8')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REF = os.path.join(ROOT, 'reference')
OUT = os.path.join(ROOT, 'public', 'data', 'campus.json')
os.makedirs(os.path.dirname(OUT), exist_ok=True)

LAT0, LON0 = 30.56, 103.998
KX, KZ = 95864.0, 110900.0
XMIN, XMAX, ZMIN, ZMAX = -1900.0, 1850.0, -1450.0, 1600.0
WORLD = box(XMIN, ZMIN, XMAX, ZMAX)

T0 = time.time()


def log(*a):
    print('[%5.1fs]' % (time.time() - T0), *a)


def conv_pt(p):
    return ((p['lon'] - LON0) * KX, -(p['lat'] - LAT0) * KZ)


def ring_from_geom(geom_pts, drop_close=True):
    pts = [conv_pt(p) for p in geom_pts]
    out = []
    for p in pts:
        if not out or (abs(out[-1][0] - p[0]) > 1e-6 or abs(out[-1][1] - p[1]) > 1e-6):
            out.append(p)
    if len(out) > 2 and abs(out[0][0] - out[-1][0]) < 1e-6 and abs(out[0][1] - out[-1][1]) < 1e-6:
        out.pop()
    return out


def tidy_ring(ring, dec=1):
    out = []
    for x, z in ring:
        p = (round(x, dec), round(z, dec))
        if not out or out[-1] != p:
            out.append(p)
    if len(out) > 2 and out[0] == out[-1]:
        out.pop()
    return out


def clean_poly(g):
    if g is None or g.is_empty:
        return None
    g = g.buffer(0)
    if g.is_empty:
        return None
    return g


def polys_of(g):
    if g is None or g.is_empty:
        return []
    if g.geom_type == 'Polygon':
        return [g] if g.area > 0.5 else []
    if g.geom_type in ('MultiPolygon', 'GeometryCollection'):
        out = []
        for p in g.geoms:
            out.extend(polys_of(p))
        return out
    return []


def poly_json(g, tol=0.35, min_area=6.0, dec=1):
    """Convert shapely (Multi)Polygon to [{o:[...],h:[...]}] in local metres."""
    g = clean_poly(g)
    if g is None:
        return []
    if tol > 0:
        gs = g.simplify(tol, preserve_topology=True)
        if gs.is_valid and not gs.is_empty:
            g = gs
    res = []
    for p in polys_of(g):
        if p.area < min_area:
            continue
        o = tidy_ring(p.exterior.coords, dec)
        if len(o) < 3:
            continue
        holes = []
        for r in p.interiors:
            rr = tidy_ring(r.coords, dec)
            if len(rr) >= 3 and abs(Polygon(rr).area) > min_area * 0.35:
                holes.append(rr)
        res.append({'o': o, 'h': holes})
    return res


def geom_from_json(parts):
    ps = []
    for p in parts:
        try:
            ps.append(Polygon(p['o'], p.get('h', [])).buffer(0))
        except Exception:
            pass
    ps = [p for p in ps if not p.is_empty]
    return unary_union(ps) if ps else Polygon()


def make_frame(geom):
    try:
        rect = geom.convex_hull.minimum_rotated_rectangle
        c = list(rect.exterior.coords)[:4]
        e1 = (c[1][0] - c[0][0], c[1][1] - c[0][1])
        e2 = (c[2][0] - c[1][0], c[2][1] - c[1][1])
        l1, l2 = math.hypot(*e1), math.hypot(*e2)
        if l1 >= l2:
            v, w, d = e1, l1, l2
        else:
            v, w, d = e2, l2, l1
        rot = math.atan2(-v[1], v[0])
        if w * d < 1e-6:
            raise ValueError
        ctr = geom.centroid
        fill = geom.area / (w * d) if w * d else 0.0
        return {
            'cx': round(ctr.x, 1), 'cz': round(ctr.y, 1),
            'w': round(w, 1), 'd': round(d, 1),
            'rot': round(rot, 4), 'fill': round(min(1.0, max(0.0, fill)), 3),
        }
    except Exception:
        ctr = geom.centroid
        return {'cx': round(ctr.x, 1), 'cz': round(ctr.y, 1), 'w': 10.0, 'd': 10.0, 'rot': 0.0, 'fill': 0.6}


class GridHash:
    def __init__(self, cell):
        self.cell = cell
        self.d = {}

    def near(self, x, z, radius):
        cx, cz = int(math.floor(x / self.cell)), int(math.floor(z / self.cell))
        k = int(math.ceil(radius / self.cell))
        r2 = radius * radius
        for i in range(cx - k, cx + k + 1):
            for j in range(cz - k, cz + k + 1):
                for (px, pz) in self.d.get((i, j), ()):
                    if (px - x) ** 2 + (pz - z) ** 2 < r2:
                        return True
        return False

    def add(self, x, z):
        k = (int(math.floor(x / self.cell)), int(math.floor(z / self.cell)))
        self.d.setdefault(k, []).append((x, z))


def smoothstep(a, b, x):
    if a == b:
        return 0.0
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


# ----------------------------------------------------------------------------
# Load sources
# ----------------------------------------------------------------------------
overpass = json.load(open(os.path.join(REF, 'overpass.json'), encoding='utf-8'))
extras = json.load(open(os.path.join(REF, 'extras.json'), encoding='utf-8'))
nominatim = json.load(open(os.path.join(REF, 'nominatim.json'), encoding='utf-8'))
elements = overpass['elements']
byid = {e['id']: e for e in elements}
log('loaded OSM', len(elements), 'elements')

# campus boundary
boundary = []
for feat in nominatim:
    if feat.get('geojson', {}).get('type') == 'Polygon':
        for lon, lat in feat['geojson']['coordinates'][0]:
            boundary.append(((lon - LON0) * KX, -(lat - LAT0) * KZ))
if not boundary:
    for feat in nominatim:
        g = feat.get('geojson', {})
        if g.get('type') == 'MultiPolygon':
            for poly in g['coordinates']:
                for lon, lat in poly[0]:
                    boundary.append(((lon - LON0) * KX, -(lat - LAT0) * KZ))
            break
campus_poly = clean_poly(Polygon(boundary))
if campus_poly.geom_type == 'MultiPolygon':
    campus_poly = max(campus_poly.geoms, key=lambda p: p.area)
log('campus boundary pts', len(boundary), 'area', round(campus_poly.area), 'valid', campus_poly.is_valid)
campus_prep = prep(campus_poly)


_campus_buf_cache = {}


def in_campus(x, z, margin=0.0):
    p = Point(x, z)
    if margin == 0.0:
        return campus_prep.contains(p)
    if margin not in _campus_buf_cache:
        _campus_buf_cache[margin] = prep(campus_poly.buffer(margin))
    return _campus_buf_cache[margin].contains(p)


# ----------------------------------------------------------------------------
# Water
# ----------------------------------------------------------------------------
def relation_polys(e):
    outers, inners = [], []
    for m in e.get('members', []):
        if m.get('type') != 'way' or 'geometry' not in m:
            continue
        r = ring_from_geom(m['geometry'])
        if len(r) < 3:
            continue
        (outers if m.get('role', 'outer') == 'outer' else inners).append(r)
    outer_polys = []
    for o in outers:
        poly = Polygon(o)
        if not poly.is_valid:
            poly = poly.buffer(0)
        outer_polys.extend(polys_of(poly))
    holes = []
    for h in inners:
        hp = Polygon(h)
        if not hp.is_valid:
            hp = hp.buffer(0)
        holes.extend(polys_of(hp))
    result = []
    for op in outer_polys:
        my_holes = [list(h.exterior.coords)[:-1] for h in holes if op.contains(h.representative_point())]
        try:
            result.append(clean_poly(Polygon(list(op.exterior.coords)[:-1], my_holes)))
        except Exception:
            result.append(op)
    return [p for p in result if p is not None and not p.is_empty]


def way_poly(e):
    r = ring_from_geom(e.get('geometry', []))
    if len(r) < 3:
        return None
    try:
        return clean_poly(Polygon(r))
    except Exception:
        return None


water_areas = []
mirror_polys = []

# Mingyuan Lake (relation)
lake_el = byid.get(9454822)
lake_polys = []
if lake_el:
    lake_polys = relation_polys(lake_el)
    for p in lake_polys:
        mirror_polys.append(p)
        water_areas.append({'id': 'lake_mingyuan', 'name': '明远湖', 'kind': 'lake', 'geoms': polys_of(p)})
log('lake polys', len(lake_polys), 'area', round(sum(p.area for p in lake_polys)))

POND_IDS = [604463305, 604463309, 604547688, 836330308, 604526845, 953475819]
POND_NAMES = {603526845: '景观水道', 604526845: '景观水道 · 北', 953475819: '景观水道 · 南', 836330308: '景观水道 · 西'}
for pid in POND_IDS:
    el = byid.get(pid)
    if not el:
        continue
    g = way_poly(el) if el['type'] == 'way' else unary_union(relation_polys(el))
    if g is None or g.is_empty:
        continue
    mirror_polys.extend(polys_of(g))
    water_areas.append({'id': 'pond_%d' % pid, 'name': el.get('tags', {}).get('name', POND_NAMES.get(pid, '')), 'kind': 'pond', 'geoms': polys_of(clean_poly(g).intersection(WORLD))})

RIVER_IDS = [291753948, 291753949]
river_geoms = []
for rid in RIVER_IDS:
    el = byid.get(rid)
    if not el:
        continue
    g = way_poly(el)
    if g is None:
        continue
    g = clean_poly(g.intersection(WORLD.buffer(-2)))
    if g is None:
        continue
    river_geoms.extend(polys_of(g))
    water_areas.append({'id': 'river_%d' % rid, 'name': '江安河', 'kind': 'river', 'geoms': polys_of(clean_poly(g))})
log('rivers', len(river_geoms), 'area', round(sum(p.area for p in river_geoms)))

water_union = clean_poly(unary_union(mirror_polys))
water_union = water_union.simplify(0.45, preserve_topology=True)
water_exp = clean_poly(water_union.buffer(3.4, join_style=2, mitre_limit=1.8))
# Make sure expanded water stays inside world for difference operations; ground diff clips anyway.
log('water union area', round(water_union.area), 'expanded holes', len(polys_of(water_exp)))

# Islands: interiors of expanded water -> land patches; ground builder already yields polygons.
# lake boundary for shore decorations
lake_geom = unary_union(lake_polys).simplify(0.4, preserve_topology=True)
lake_outer = max(polys_of(lake_geom), key=lambda p: p.area)
lake_ring = LineString(lake_outer.exterior.coords)

# ----------------------------------------------------------------------------
# Buildings
# ----------------------------------------------------------------------------
CUSTOM = {
    '江安图书馆': dict(style='library', floors=7, height=31.0, kind='library', landmark=True, custom=True),
    '一教A': dict(style='teach1', floors=6, height=27.0, kind='teaching', landmark=True, custom=True),
    '一教B': dict(style='teach1', floors=6, height=27.0, kind='teaching', landmark=True, custom=True),
    '一教C': dict(style='teach1', floors=6, height=27.0, kind='teaching', landmark=True, custom=True),
    '一教D': dict(style='teach1', floors=6, height=27.0, kind='teaching', landmark=True, custom=True),
    '实验大楼': dict(style='laboratory', floors=5, height=24.0, kind='laboratory', landmark=True, custom=True),
    '行政楼': dict(style='admin', floors=8, height=34.0, kind='admin', landmark=True, custom=True),
    '综合楼': dict(style='complex', floors=6, height=26.0, kind='complex', landmark=True, custom=True),
    '第二基础教学实验楼': dict(style='lab2', floors=5, height=22.0, kind='laboratory', landmark=True, custom=True),
    '建筑与环境学院': dict(style='arch', floors=5, height=22.0, kind='academic', landmark=True, custom=True),
    '法学院': dict(style='law', floors=6, height=26.0, kind='academic', landmark=True, custom=False),
    '艺术学院': dict(style='art', floors=5, height=22.0, kind='academic', landmark=True, custom=False),
    '艺术学院工坊': dict(style='industrial', floors=2, height=9.5, kind='academic', landmark=False, custom=False),
    '体院馆': dict(style='gym', floors=2, height=26.0, kind='gym', landmark=True, custom=True),
    '未来游泳馆': dict(style='natatorium', floors=3, height=21.0, kind='gym', landmark=True, custom=True),
    '四川大学瑞升网球训练中心': dict(style='tennis', floors=2, height=15.0, kind='gym', landmark=False, custom=True),
    '文科楼一区': dict(style='humanities', floors=6, height=25.0, kind='academic', landmark=True, custom=False),
    '文科楼二区': dict(style='humanities', floors=6, height=25.0, kind='academic', landmark=True, custom=False),
    '文科楼三区': dict(style='humanities', floors=6, height=25.0, kind='academic', landmark=True, custom=False),
    '外国语学院': dict(style='foreign', floors=6, height=24.0, kind='academic', landmark=False, custom=False),
    '江安医院': dict(style='hospital', floors=5, height=19.0, kind='hospital', landmark=False, custom=False),
    '门诊楼': dict(style='hospital', floors=4, height=16.0, kind='hospital', landmark=False, custom=False),
    '西园一餐厅、小吃城': dict(style='canteen', floors=3, height=16.0, kind='canteen', landmark=False, custom=False),
    '西园二食堂': dict(style='canteen', floors=3, height=15.0, kind='canteen', landmark=False, custom=False),
    '东园餐厅': dict(style='canteen', floors=3, height=15.0, kind='canteen', landmark=False, custom=False),
    '香港马会大厦': dict(style='modern', floors=7, height=30.0, kind='academic', landmark=False, custom=False),
    '网安靶场': dict(style='modern', floors=4, height=17.0, kind='academic', landmark=False, custom=False),
    '材料实验室': dict(style='industrial', floors=3, height=15.0, kind='industrial', landmark=False, custom=False),
    '基础力学实验室': dict(style='industrial', floors=3, height=14.0, kind='industrial', landmark=False, custom=False),
    '土木结构实验室': dict(style='industrial', floors=4, height=18.0, kind='industrial', landmark=False, custom=False),
    '工程基础实验中心': dict(style='industrial', floors=4, height=17.0, kind='industrial', landmark=False, custom=False),
    '制造工程实验楼': dict(style='industrial', floors=4, height=18.0, kind='industrial', landmark=False, custom=False),
    '纳米医学技术实验楼': dict(style='industrial', floors=4, height=18.0, kind='industrial', landmark=False, custom=False),
    '新能源与低碳技术研究院': dict(style='industrial', floors=4, height=15.5, kind='industrial', landmark=False, custom=False),
    '实验动物中心': dict(style='industrial', floors=3, height=12.0, kind='industrial', landmark=False, custom=False),
    '水利水电学院实验办公基地': dict(style='industrial', floors=3, height=15.0, kind='industrial', landmark=False, custom=False),
    '制造梦工厂': dict(style='industrial', floors=3, height=14.0, kind='industrial', landmark=False, custom=False),
    '体育学院': dict(style='faculty', floors=4, height=16.5, kind='faculty', landmark=False, custom=False),
    '东园一舍': dict(style='dorm2', floors=6, height=20.0, kind='dorm', landmark=False, custom=False),
    '东园二舍': dict(style='dorm2', floors=6, height=20.0, kind='dorm', landmark=False, custom=False),
    '东园三舍': dict(style='dorm2', floors=6, height=20.0, kind='dorm', landmark=False, custom=False),
    '菜鸟驿站': dict(style='lowrise', floors=2, height=8.5, kind='service', landmark=False, custom=False),
    '收发室': dict(style='lowrise', floors=2, height=8.0, kind='service', landmark=False, custom=False),
}
ALIAS = {
    '行政楼': '明远楼', '综合楼': '易明楼', '实验大楼': '启智楼',
    '第二基础教学实验楼': '水明楼', '建筑与环境学院': '筑景楼', '艺术学院': '翰雅楼',
    '体院馆': '江安体育馆', '文科楼一区': '文襄楼·一区', '文科楼二区': '文襄楼·二区',
    '文科楼三区': '文襄楼·三区', '一教A': '启明楼', '一教B': '启明楼', '一教C': '启明楼', '一教D': '启明楼',
    '西园一餐厅、小吃城': '西园一餐厅 · 小吃城',
}


def det_int(key, mod):
    return int(hashlib.md5(str(key).encode()).hexdigest()[:8], 16) % mod


def classify(name, tags, area, inside, eid):
    h = det_int(eid, 9973)
    if name in CUSTOM:
        c = dict(CUSTOM[name])
        return c
    if tags.get('amenity') == 'library':
        return dict(style='library', floors=7, height=31.0, kind='library', landmark=True, custom=True)
    if '宿舍' in name or tags.get('building') == 'dormitory':
        fl = 6
        if '东校园' in name or '东园学生' in name:
            fl = 6
        return dict(style='dorm', floors=fl, height=21.0, kind='dorm', landmark=False, custom=False)
    if tags.get('amenity') == 'restaurant' or '食堂' in name or '餐厅' in name:
        return dict(style='canteen', floors=3, height=15.0, kind='canteen', landmark=False, custom=False)
    if inside:
        if area > 3800:
            return dict(style='complex', floors=4, height=17.0, kind='academic', landmark=False, custom=False)
        if area < 450:
            return dict(style='lowrise', floors=2, height=8.0, kind='service', landmark=False, custom=False)
        style = ['generic', 'faculty', 'industrial', 'generic', 'faculty'][h % 5]
        fl = 3 + (h // 5) % 3
        return dict(style=style, floors=fl, height=round(fl * 3.7 + 1.2, 1), kind='generic', landmark=False, custom=False)
    # outside campus: city context
    if tags.get('building') in ('school', 'college') or '学院' in name or '学校' in name:
        return dict(style='generic', floors=5, height=19.0, kind='generic', landmark=False, custom=False)
    if tags.get('building') == 'hospital':
        return dict(style='hospital', floors=6, height=22.0, kind='hospital', landmark=False, custom=False)
    if area < 380:
        return dict(style='lowrise', floors=2 + h % 2, height=8.0 + h % 2 * 3.0, kind='generic', landmark=False, custom=False)
    fl = 6 + h % 12
    style = 'tower' if fl >= 11 else 'residential'
    return dict(style=style, floors=fl, height=round(fl * 3.05 + 1.5, 1), kind='city', landmark=False, custom=False)


def roof_spots(geom, seed, n=6):
    try:
        inner = geom.buffer(-2.4)
        if inner.is_empty:
            inner = geom.buffer(-0.8)
        if inner.is_empty:
            p = geom.representative_point()
            return [[round(p.x, 1), round(p.y, 1)]]
        if inner.geom_type == 'MultiPolygon':
            inner = max(inner.geoms, key=lambda p: p.area)
        minx, minz, maxx, maxz = inner.bounds
        step = max(5.0, math.sqrt(inner.area) / 3.6)
        pts = []
        nx = max(1, int((maxx - minx) / step))
        nz = max(1, int((maxz - minz) / step))
        for i in range(nx + 1):
            for j in range(nz + 1):
                x = minx + (i + 0.5) * (maxx - minx) / (nx + 1)
                z = minz + (j + 0.5) * (maxz - minz) / (nz + 1)
                if inner.contains(Point(x, z)):
                    pts.append([round(x, 1), round(z, 1)])
        if not pts:
            p = inner.representative_point()
            return [[round(p.x, 1), round(p.y, 1)]]
        rng = random.Random(seed)
        rng.shuffle(pts)
        return pts[:n]
    except Exception:
        p = geom.representative_point()
        return [[round(p.x, 1), round(p.y, 1)]]


buildings = []
bld_polys = []
log('building extraction...')
for e in elements:
    t = e.get('tags', {})
    name = t.get('name', '')
    is_future_pool = (e['type'] == 'way' and e['id'] == 1174250744)
    if 'building' not in t and not is_future_pool:
        continue
    parts_raw = []
    if e['type'] == 'way' and 'geometry' in e:
        g = way_poly(e)
        if g is not None:
            parts_raw.extend(polys_of(g))
    elif e['type'] == 'relation':
        parts_raw = [p for p in relation_polys(e) if p is not None]
    if not parts_raw:
        continue
    parts_raw = [p.simplify(0.12, preserve_topology=True) if p.area > 60 else p for p in parts_raw]
    parts_raw = [clean_poly(p) for p in parts_raw]
    parts_raw = [p for p in parts_raw if p is not None and not p.is_empty and p.area > 4]
    if not parts_raw:
        continue
    geom = unary_union(parts_raw)
    area = geom.area
    ctr = geom.centroid
    inside = in_campus(ctr.x, ctr.y)
    if is_future_pool:
        name = '未来游泳馆'
    cls = classify(name, t, area, inside, e['id'])
    parts = []
    for p in parts_raw:
        for q in poly_json(p, tol=0.22, min_area=4.0):
            parts.append(q)
    if not parts:
        continue
    frame = make_frame(geom)
    if not is_future_pool and name in CUSTOM and frame['fill'] < 0.5 and cls['style'] in ('dorm',):
        pass
    eid = ('r' if e['type'] == 'relation' else 'w') + str(e['id'])
    b = {
        'id': eid,
        'name': name,
        'alias': ALIAS.get(name),
        'kind': cls['kind'],
        'style': cls['style'],
        'floors': cls['floors'],
        'height': cls['height'],
        'area': round(area),
        'landmark': bool(cls.get('landmark')),
        'custom': bool(cls.get('custom')),
        'inside': inside,
        'frame': frame,
        'parts': parts,
    }
    if not cls.get('custom'):
        b['roof'] = roof_spots(geom, eid, 6 if area > 1200 else 3)
    if cls['style'] in ('canteen', 'faculty') and frame['fill'] > 0.8 and area > 450:
        b['pitched'] = True
    buildings.append(b)
    bld_polys.append(geom)

log('buildings', len(buildings), 'landmarks', sum(1 for b in buildings if b['landmark']))
by_name = {}
for b in buildings:
    if b['name']:
        by_name.setdefault(b['name'], []).append(b)


def find_b(name):
    return by_name.get(name, [])


# ----------------------------------------------------------------------------
# Roads & Long Bridge
# ----------------------------------------------------------------------------
LONG_BRIDGE_IDS = {604437738, 604437739, 681334499, 681334500, 925892660, 925892661, 925892662, 925892663,
                   925892664, 925892665, 925892666, 925892667, 925892668}


def road_width(t, inside):
    cls = t.get('highway', '')
    name = t.get('name', '')
    lanes = 0
    try:
        lanes = int(str(t.get('lanes', '0')).split(';')[0])
    except Exception:
        lanes = 0
    if cls == 'primary':
        return 36.0 if '大件路' in name else 28.0
    if cls == 'secondary':
        return 26.0 if '川大路' in name else 20.0
    if cls == 'tertiary':
        if '环形大道' in name:
            return 15.0
        return 16.0 if inside else 13.0
    if cls == 'unclassified':
        return 9.0 if inside else 8.0
    if cls == 'residential':
        return 6.8 if lanes <= 2 else 9.0
    if cls == 'living_street':
        return 5.5
    if cls == 'service':
        return 4.4
    if cls == 'pedestrian':
        return 6.4
    if cls == 'footway':
        return 2.5
    if cls == 'path':
        return 2.0
    if cls == 'steps':
        return 2.2
    if cls == 'cycleway':
        return 2.2
    return 5.0


roads = []
road_lines_for_barrier = []
skip_classes = {'construction', 'proposed', 'raceway', 'bus_guideway'}
for e in elements:
    if e['type'] != 'way' or 'geometry' not in e:
        continue
    t = e.get('tags', {})
    if 'highway' not in t:
        continue
    cls = t['highway']
    if cls in skip_classes or cls not in ('primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'pedestrian', 'footway', 'path', 'steps', 'cycleway'):
        continue
    if e['id'] in LONG_BRIDGE_IDS:
        continue
    try:
        layer = float(t.get('layer', 0))
    except Exception:
        layer = 0.0
    if t.get('tunnel') in ('yes', 'building_passage') or layer < 0:
        continue
    if cls == 'pedestrian' and t.get('area') == 'yes':
        # asphalt square handled as plaza/paving
        continue
    pts = ring_from_geom(e['geometry'])
    if len(pts) < 2:
        continue
    line = LineString(pts)
    if not line.intersects(WORLD.buffer(120)):
        continue
    if line.length < 1.5:
        continue
    # clip to world + 100m
    line = line.intersection(WORLD.buffer(100))
    if line.is_empty:
        continue
    segs = [line] if line.geom_type == 'LineString' else [g for g in getattr(line, 'geoms', []) if g.geom_type == 'LineString']
    mid = line.interpolate(0.5, normalized=True)
    inside = in_campus(mid.x, mid.y, 30.0)
    width = road_width(t, inside)
    if t.get('lanes'):
        pass
    bridge = t.get('bridge') in ('yes', 'viaduct', 'boardwalk')
    name = t.get('name', '')
    for seg in segs:
        if seg.length < 1.5:
            continue
        ls = seg.simplify(0.45, preserve_topology=False)
        if ls.geom_type != 'LineString':
            continue
        path = [[round(x, 1), round(z, 1)] for x, z in ls.coords]
        if len(path) < 2:
            continue
        roads.append({
            'id': 'w%d' % e['id'], 'name': name, 'cls': cls, 'width': round(width, 1),
            'bridge': bool(bridge), 'inside': bool(inside), 'path': path,
            'area': t.get('area') == 'yes',
        })
        if not bridge:
            road_lines_for_barrier.append(ls)
log('roads', len(roads), 'bridges', sum(1 for r in roads if r['bridge']))

# Long Bridge assembly
def way_path(wid):
    el = byid.get(wid)
    if not el:
        return []
    return ring_from_geom(el.get('geometry', []))


def join_paths(ids):
    out = []
    for wid in ids:
        p = way_path(wid)
        if not p:
            continue
        if byid[wid].get('tags', {}).get('bridge') is None and wid in (925892662, 925892663):
            pass
        if out and math.hypot(out[-1][0] - p[0][0], out[-1][1] - p[0][1]) < 8:
            p = p[1:]
        elif out and math.hypot(out[-1][0] - p[-1][0], out[-1][1] - p[-1][1]) < 8:
            p = list(reversed(p))[1:]
        elif out:
            # bridge segments could be reversed
            if math.hypot(out[-1][0] - p[0][0], out[-1][1] - p[0][1]) > math.hypot(out[-1][0] - p[-1][0], out[-1][1] - p[-1][1]):
                p = list(reversed(p))
        out.extend(p)
    # simplify tiny collinear while keeping bends
    return [[round(x, 1), round(z, 1)] for x, z in out]


north_deck = join_paths([604437739, 925892660, 925892663, 681334499])
south_deck = join_paths([604437738, 925892661, 925892662, 681334500])
link_ids = [925892664, 925892665, 925892666, 925892667, 925892668]
link_paths = []
for lid in link_ids:
    p = way_path(lid)
    if len(p) >= 2:
        link_paths.append({'a': [round(p[0][0], 1), round(p[0][1], 1)], 'b': [round(p[-1][0], 1), round(p[-1][1], 1)]})
# west small links (two 2-point service bridges in OSM west of deck) ignored unless present
log('long bridge decks', len(north_deck), len(south_deck), 'links', len(link_paths))

# ----------------------------------------------------------------------------
# Pitches & plazas
# ----------------------------------------------------------------------------
PITCH_DEF = {
    604464166: dict(kind='stadium', name='第一运动场', style='stadium'),
    599640325: dict(kind='track', name='二号运动场', style='track'),
    599640330: dict(kind='courts', name='二号运动场 · 球场区', style='courts'),
    599640324: dict(kind='training', name='训练场', style='training'),
    599562720: dict(kind='pool', name='游泳场', style='pool'),
    599562722: dict(kind='tennis', name='网球场', style='tennis'),
}
pitches = []
pitch_polys = []
for pid, meta in PITCH_DEF.items():
    el = byid.get(pid)
    if not el:
        continue
    g = way_poly(el)
    if g is None:
        continue
    pitches.append({
        'id': 'w%d' % pid, 'name': meta['name'], 'kind': meta['kind'], 'style': meta['style'],
        'frame': make_frame(g), 'outer': poly_json(g, tol=0.3, min_area=10)[0]['o'] if poly_json(g, tol=0.3, min_area=10) else [],
    })
    pitch_polys.append(g)
log('pitches', [(p['name'], p['frame']['w'], p['frame']['d']) for p in pitches])

# plazas
plazas = []
plaza_polys = []
qing_el = next((e for e in extras['elements'] if e.get('type') == 'way' and e.get('id') == 925856181), None)
if qing_el:
    g = way_poly(qing_el)
    if g is not None:
        plazas.append({'id': 'qingchun', 'name': '青春广场', 'style': 'qingchun', 'outer': poly_json(g, tol=0.3, min_area=10)[0]['o'], 'holes': []})
        plaza_polys.append(g)
know_el = byid.get(920925179)
if know_el:
    g = way_poly(know_el)
    if g is not None:
        plazas.append({'id': 'knowledge', 'name': '知识广场', 'style': 'knowledge', 'outer': poly_json(g, tol=0.25, min_area=10)[0]['o'], 'holes': []})
        plaza_polys.append(g)
# Mingyuan forecourt aligned with admin building
adm = (find_b('行政楼') or [None])[0]
if adm:
    fr = adm['frame']
    rot = fr['rot']
    lx, lz = 0.0, fr['d'] / 2 + 9.0
    cxx = fr['cx'] + math.cos(rot) * lx + math.sin(rot) * lz
    czz = fr['cz'] - math.sin(rot) * lx + math.cos(rot) * lz
    w2, d2 = 16.0, 9.5
    corners_local = [(-w2, -d2), (w2, -d2), (w2, d2), (-w2, d2)]
    corners = []
    for lx, lz in corners_local:
        corners.append([round(cxx + math.cos(rot) * lx + math.sin(rot) * lz, 1),
                        round(czz - math.sin(rot) * lx + math.cos(rot) * lz, 1)])
    gp = Polygon(corners)
    plazas.append({'id': 'mingyuan', 'name': '明远广场', 'style': 'axis', 'outer': tidy_ring(corners, 1), 'holes': []})
    plaza_polys.append(gp)
# OSM asphalt pedestrian square near law school -> paving
pav_el = byid.get(1054966089)
if pav_el:
    g = way_poly(pav_el)
    if g is not None:
        plazas.append({'id': 'paving_law', 'name': '', 'style': 'paving', 'outer': poly_json(g, tol=0.3, min_area=10)[0]['o'], 'holes': []})
        plaza_polys.append(g)
log('plazas', [(p['name'], p['style']) for p in plazas])

# ----------------------------------------------------------------------------
# Greens
# ----------------------------------------------------------------------------
greens = []
for e in elements:
    if e['type'] != 'way' or 'geometry' not in e:
        continue
    t = e.get('tags', {})
    lu = t.get('landuse', '')
    le = t.get('leisure', '')
    na = t.get('natural', '')
    if not (lu in ('grass', 'forest', 'recreation_ground') or le in ('park', 'garden', 'recreation_ground') or na in ('wood', 'scrub', 'grassland')):
        continue
    if t.get('name') == '知识广场':
        continue
    try:
        g = way_poly(e)
    except Exception:
        g = None
    if g is None or g.area < 80:
        continue
    if not g.intersects(WORLD):
        continue
    kind = 'forest' if (lu in ('forest',) or na == 'wood') else ('park' if le in ('park', 'garden', 'recreation_ground') else 'lawn')
    if na == 'scrub':
        kind = 'park'
    cut = clean_poly(g.difference(water_exp).intersection(WORLD))
    if cut is None or cut.area < 50:
        continue
    pj = poly_json(cut, tol=0.8, min_area=45)
    if not pj:
        continue
    greens.append({'id': 'w%d' % e['id'], 'name': t.get('name', ''), 'kind': kind, 'polys': pj})
log('greens', len(greens), 'area', round(sum(Polygon(p['o'], p['h']).area for g in greens for p in g['polys'])))

# ----------------------------------------------------------------------------
# Grounds & banks (holes for mirror-reflective water)
# ----------------------------------------------------------------------------
log('building grounds...')
ground_base = clean_poly(WORLD.difference(water_exp))
ground_campus = clean_poly(campus_poly.intersection(WORLD).difference(water_exp))
banks = clean_poly(water_exp.difference(water_union).intersection(WORLD))
grounds = {
    'base': poly_json(ground_base, tol=0.35, min_area=20),
    'campus': poly_json(ground_campus, tol=0.35, min_area=20),
    'banks': poly_json(banks, tol=0.3, min_area=4),
}
log('ground base polys', len(grounds['base']), 'campus polys', len(grounds['campus']), 'banks', len(grounds['banks']))

# ----------------------------------------------------------------------------
# Synthetic landmark specs
# ----------------------------------------------------------------------------
# Water hall (attached to south-west facing edge of the laboratory building)
wa = (381.0, 196.9)
wt = (-0.608, -0.794)
wo = (-0.79, 0.622)
pool_half_w = 21.0
pool_near, pool_far = -3.0, 27.0
pool_pts = []
for a, b in [(-pool_half_w, pool_near), (-pool_half_w, pool_far), (pool_half_w, pool_far), (pool_half_w, pool_near)]:
    pool_pts.append([round(wa[0] + wt[0] * a + wo[0] * b, 1), round(wa[1] + wt[1] * a + wo[1] * b, 1)])
water_hall = {
    'anchor': [wa[0], wa[1]], 'tangent': list(wt), 'outward': list(wo),
    'halfWidth': 16.5, 'depth': 15.0, 'y': 11.6, 'height': 9.4,
    'pool': pool_pts,
}

# Buhaoshan hill
hill = {
    'name': '不高山', 'cx': -602.0, 'cz': -188.0, 'rx': 86.0, 'rz': 60.0, 'rot': 0.42, 'height': 9.6,
}

# ----------------------------------------------------------------------------
# Exclusions & barriers for plants / props
# ----------------------------------------------------------------------------
log('preparing barriers...')
all_bld_union = unary_union(bld_polys)
road_barriers = []
for r in roads:
    if r['bridge']:
        continue
    try:
        ls = LineString(r['path'])
        road_barriers.append(ls.buffer(r['width'] / 2 + (1.6 if r['cls'] in ('footway', 'path', 'steps') else 2.4)))
    except Exception:
        pass
road_union = unary_union(road_barriers) if road_barriers else Polygon()
pitch_union = unary_union([p.buffer(2.5) for p in pitch_polys]) if pitch_polys else Polygon()
plaza_union = unary_union([p.buffer(1.8) for p in plaza_polys]) if plaza_polys else Polygon()
building_barrier_5 = unary_union([p.buffer(5.0) for p in bld_polys])
building_barrier_2 = unary_union([p.buffer(2.0) for p in bld_polys])
water_barrier = water_exp.buffer(0.8)
plant_barrier = clean_poly(unary_union([building_barrier_5, road_union, pitch_union, plaza_union, water_barrier]))
plant_ok = prep(plant_barrier)
campus_inner = campus_poly.buffer(-5.0)
campus_inner_ok = prep(campus_inner)
lake_corridor = unary_union([LineString(north_deck).buffer(13.0), LineString(south_deck).buffer(13.0)])
waterhall_poly = Polygon(pool_pts).buffer(1.0)
barrier_reeds = prep(unary_union([building_barrier_2, pitch_union, unary_union([LineString(r['path']).buffer(r['width'] / 2 + 1.2) for r in roads if not r['bridge']]), waterhall_poly]))
log('barriers ready')


def free_plant(x, z):
    return not plant_ok.contains(Point(x, z))


def hill_height(x, z):
    # must match JS implementation
    dx, dz = x - hill['cx'], z - hill['cz']
    c, s = math.cos(hill['rot']), math.sin(hill['rot'])
    # JS local x = dx*cos + dz*sin ; local z = -dx*sin + dz*cos
    u = dx * c + dz * s
    v = -dx * s + dz * c
    r2 = (u / hill['rx']) ** 2 + (v / hill['rz']) ** 2
    if r2 >= 1:
        return 0.0
    return hill['height'] * (1 - r2) ** 2


trees = []  # [x,z,type,scale,rot,shade]
thash = GridHash(4.6)


def add_tree(x, z, t, s, rng, spacing=5.0):
    if thash.near(x, z, spacing):
        return False
    thash.add(x, z)
    trees.append([round(x, 1), round(z, 1), int(t), round(s, 2), round(rng.random() * 6.28, 2), round(rng.random(), 2)])
    return True


rng = random.Random(20261217)
# green masks for type selection
wood_polys = []
park_polys = []
for g in greens:
    pg = geom_from_json(g['polys'])
    if g['kind'] == 'forest':
        wood_polys.extend(polys_of(pg))
    else:
        park_polys.extend(polys_of(pg))
wood_union = unary_union(wood_polys) if wood_polys else Polygon()
wood_ok = prep(wood_union.buffer(0))
park_union = unary_union(park_polys) if park_polys else Polygon()
park_ok = prep(park_union.buffer(0))
lake_band = lake_outer.buffer(72.0).difference(lake_outer.buffer(-5))
lake_band_ok = prep(lake_band)
log('tree placement: campus random...')

b = campus_poly.bounds
count = 0
for _ in range(26000):
    if count >= 2250:
        break
    x = rng.uniform(b[0], b[2])
    z = rng.uniform(b[1], b[3])
    pt = Point(x, z)
    if not campus_inner_ok.contains(pt) or plant_ok.contains(pt):
        continue
    in_lake_band = lake_band_ok.contains(pt)
    in_wood = wood_ok.contains(pt)
    in_park = park_ok.contains(pt)
    if not (in_lake_band or in_wood or in_park) and rng.random() < 0.42:
        continue
    u = rng.random()
    if in_wood:
        t = 1 if u < 0.5 else (0 if u < 0.93 else 3)
    elif in_lake_band:
        t = 2 if u < 0.3 else (1 if u < 0.42 else (0 if u < 0.96 else 3))
    else:
        t = 1 if u < 0.12 else (3 if u < 0.16 else 0)
    if t == 1:
        s = rng.uniform(0.85, 1.3)
    elif t == 2:
        s = rng.uniform(0.95, 1.35)
    else:
        s = rng.uniform(0.85, 1.5)
    if add_tree(x, z, t, s, rng, 5.4):
        count += 1

log('trees campus random', count)
# dense lakeshore
cnt2 = 0
lb = lake_outer.buffer(62.0).bounds
for _ in range(22000):
    if cnt2 >= 1200:
        break
    x = rng.uniform(lb[0], lb[2])
    z = rng.uniform(lb[1], lb[3])
    pt = Point(x, z)
    if not campus_inner_ok.contains(pt) or plant_ok.contains(pt):
        continue
    if not lake_band_ok.contains(pt):
        continue
    u = rng.random()
    t = 2 if u < 0.38 else (1 if u < 0.48 else (0 if u < 0.97 else 3))
    s = rng.uniform(0.85, 1.35) if t != 1 else rng.uniform(0.8, 1.15)
    if add_tree(x, z, t, s, rng, 4.7):
        cnt2 += 1
log('trees lake band', cnt2)

# extra woods/parks clusters (incl. 不高山)
cnt3 = 0
for g in greens:
    if cnt3 >= 650:
        break
    if g['kind'] not in ('forest', 'park'):
        continue
    pg = geom_from_json(g['polys'])
    for p in polys_of(pg):
        if p.area < 200:
            continue
        gb = p.bounds
        tries = min(900, int(p.area / 6))
        added_here = 0
        for _ in range(tries):
            if cnt3 >= 650 or added_here > 90:
                break
            x = rng.uniform(gb[0], gb[2])
            z = rng.uniform(gb[1], gb[3])
            if not p.contains(Point(x, z)):
                continue
            if not campus_inner_ok.contains(Point(x, z)) or plant_ok.contains(Point(x, z)):
                continue
            u = rng.random()
            if g['kind'] == 'forest':
                t = 1 if u < 0.55 else (0 if u < 0.97 else 3)
            else:
                t = 1 if u < 0.2 else (0 if u < 0.96 else 3)
            s = rng.uniform(0.8, 1.26) if t == 1 else rng.uniform(0.9, 1.42)
            if add_tree(x, z, t, s, rng, 4.5):
                cnt3 += 1
                added_here += 1
log('trees wood/park cluster', cnt3)

# outside parks (west park & others) low density
cnt4 = 0
for g in greens:
    if g['kind'] != 'park':
        continue
    pg = geom_from_json(g['polys'])
    for p in polys_of(pg):
        if not campus_poly.intersects(p):
            pass
        if campus_inner.contains(p.representative_point()):
            continue
        if p.area < 1500 or not p.intersects(WORLD):
            continue
        gb = p.bounds
        added = 0
        for _ in range(700):
            if added >= 55 or cnt4 >= 260:
                break
            x = rng.uniform(gb[0], gb[2])
            z = rng.uniform(gb[1], gb[3])
            if not p.contains(Point(x, z)) or plant_ok.contains(Point(x, z)):
                continue
            t = 1 if rng.random() < 0.3 else 0
            s = rng.uniform(0.85, 1.35)
            if add_tree(x, z, t, s, rng, 6.0):
                cnt4 += 1
                added += 1
log('trees outside parks', cnt4)

# street trees along campus roads
cnt5 = 0
for r in roads:
    if r['bridge'] or not r['inside']:
        continue
    if r['cls'] not in ('tertiary', 'residential', 'unclassified', 'pedestrian'):
        continue
    try:
        ls = LineString(r['path'])
    except Exception:
        continue
    L = ls.length
    if L < 25:
        continue
    spacing = 21.0 if r['cls'] != 'pedestrian' else 18.0
    n = int(L / spacing)
    off = r['width'] / 2 + 3.4
    for i in range(1, n):
        d = i * spacing + (5.0 if r['cls'] == 'pedestrian' else 3.5)
        if d > L - 4:
            break
        for side in ((1, -1) if r['cls'] != 'pedestrian' else (1,)):
            p0 = ls.interpolate(d - 2.0)
            p1 = ls.interpolate(min(L, d + 2.0))
            dx, dz = p1.x - p0.x, p1.y - p0.y
            dl = math.hypot(dx, dz) or 1.0
            nx, nz = dz / dl * side, -dx / dl * side
            x, z = p0.x + nx * off, p0.y + nz * off
            if not campus_inner.contains(Point(x, z)):
                # allow slightly outside mapped core
                if not in_campus(x, z):
                    continue
            if plant_ok.contains(Point(x, z)):
                continue
            if waterhall_poly.buffer(2).contains(Point(x, z)):
                continue
            t = 1 if (cnt5 % 7 == 3) else 0
            s = rng.uniform(0.95, 1.3) if t == 0 else rng.uniform(0.8, 1.05)
            if add_tree(x, z, t, s, rng, 5.2):
                cnt5 += 1
log('trees street', cnt5)

# lakeshore extra trees
cnt6 = 0
shore_len = lake_ring.length
n_shore = int(shore_len / 9.0)
for i in range(n_shore):
    if cnt6 >= 420:
        break
    d = (i + 0.35) * 9.0
    p0 = lake_ring.interpolate((d - 2.0) % shore_len)
    p1 = lake_ring.interpolate((d + 2.0) % shore_len)
    dx, dz = p1.x - p0.x, p1.y - p0.y
    dl = math.hypot(dx, dz) or 1.0
    nx, nz = dz / dl, -dx / dl
    for side in (1, -1):
        off = rng.uniform(6.5, 11.0)
        x, z = p0.x + nx * side * off, p0.y + nz * side * off
        if not in_campus(x, z):
            continue
        if plant_ok.contains(Point(x, z)):
            continue
        if lake_corridor.buffer(2).contains(Point(x, z)):
            continue
        if abs(hill_height(x, z)) > 0.3:
            continue
        t = 2 if rng.random() < 0.55 else 0
        s = rng.uniform(0.95, 1.32)
        if add_tree(x, z, t, s, rng, 5.0):
            cnt6 += 1
            break
log('trees shore', cnt6)
log('TOTAL trees', len(trees))

# ----------------------------------------------------------------------------
# Lotus pads & reeds around lake
# ----------------------------------------------------------------------------
lotus = []
lh = GridHash(2.0)
lb_bounds = lake_outer.buffer(26).bounds
for _ in range(9000):
    if len(lotus) >= 560:
        break
    x = rng.uniform(lb_bounds[0], lb_bounds[2])
    z = rng.uniform(lb_bounds[1], lb_bounds[3])
    pt = Point(x, z)
    if not lake_outer.contains(pt):
        continue
    if lake_outer.exterior.distance(pt) > 21.0 or lake_outer.exterior.distance(pt) < 2.5:
        continue
    if lake_corridor.buffer(2).contains(pt):
        continue
    # islands boundary
    skip = False
    for r in lake_outer.interiors:
        if LineString(r).distance(pt) < 6.0:
            skip = True
            break
    if skip:
        continue
    if lh.near(x, z, 2.3):
        continue
    lh.add(x, z)
    s = rng.uniform(0.55, 1.35)
    lotus.append([round(x, 1), round(z, 1), round(s, 2), round(rng.random(), 2)])
log('lotus', len(lotus))

reeds = []
rh = GridHash(2.4)
rh_geo = lake_outer.exterior
rs = LineString(rh_geo.coords)
rlen = rs.length
steps = int(rlen / 4.8)
for i in range(steps):
    if len(reeds) >= 980:
        break
    d = (i + rng.random()) * 4.8
    p0 = rs.interpolate(d % rlen)
    p1 = rs.interpolate(min(rlen, (d + 2.0) % rlen))
    dx, dz = p1.x - p0.x, p1.y - p0.y
    dl = math.hypot(dx, dz) or 1.0
    nx, nz = dz / dl, -dx / dl
    if lake_outer.contains(Point(p0.x + nx * 1.5, p0.y + nz * 1.5)):
        nx, nz = -nx, -nz
    pt = Point(p0.x + nx * rng.uniform(0.9, 3.2), p0.y + nz * rng.uniform(0.9, 3.2))
    if not in_campus(pt.x, pt.y):
        continue
    if lake_corridor.buffer(1).contains(pt) or barrier_reeds.contains(pt):
        continue
    if rh.near(pt.x, pt.y, 2.6):
        continue
    rh.add(pt.x, pt.y)
    reeds.append([round(pt.x, 1), round(pt.y, 1), round(rng.uniform(0.65, 1.35), 2), round(rng.random(), 2)])
# reeds along canal north of lab & south ponds
for pid in (604526845, 604547688, 836330308):
    el = byid.get(pid)
    if not el:
        continue
    g = way_poly(el)
    if g is None:
        continue
    line = g.exterior
    L = line.length
    n = int(L / 11.0)
    for i in range(n):
        if len(reeds) >= 1350:
            break
        p0 = line.interpolate((i + 0.4) * 11.0 % L)
        p1 = line.interpolate(((i + 0.4) * 11.0 + 2.0) % L)
        dx, dz = p1.x - p0.x, p1.y - p0.y
        dl = math.hypot(dx, dz) or 1.0
        nx, nz = dz / dl, -dx / dl
        if g.contains(Point(p0.x + nx * 1.5, p0.y + nz * 1.5)):
            nx, nz = -nx, -nz
        off = rng.uniform(0.8, 2.6)
        x, z = p0.x + nx * off, p0.y + nz * off
        if not in_campus(x, z):
            continue
        pt = Point(x, z)
        if barrier_reeds.contains(pt) or lake_corridor.buffer(1).contains(pt):
            continue
        if rh.near(x, z, 2.2):
            continue
        rh.add(x, z)
        reeds.append([round(x, 1), round(z, 1), round(rng.uniform(0.55, 1.15), 2), round(rng.random(), 2)])
log('reeds', len(reeds))

# ----------------------------------------------------------------------------
# Street lamps
# ----------------------------------------------------------------------------
lamps = []
lamp_hash = GridHash(7.0)
lamp_barrier = prep(unary_union([building_barrier_2, water_barrier, pitch_union, plaza_union]))
log('lamps...')
for r in roads:
    if r['bridge'] or not r['inside']:
        continue
    if r['cls'] not in ('tertiary', 'residential', 'unclassified', 'pedestrian'):
        continue
    if r['name'] == '长桥':
        continue
    try:
        ls = LineString(r['path'])
    except Exception:
        continue
    L = ls.length
    if L < 18:
        continue
    spacing = 27.0 if r['cls'] != 'pedestrian' else 21.0
    off = r['width'] / 2 + 1.5
    d = 7.0
    idx = 0
    while d < L - 5:
        side = 1 if idx % 2 == 0 else -1
        p0 = ls.interpolate(max(0, d - 2.0))
        p1 = ls.interpolate(min(L, d + 2.0))
        dx, dz = p1.x - p0.x, p1.y - p0.y
        dl = math.hypot(dx, dz) or 1.0
        nx, nz = dz / dl * side, -dx / dl * side
        x, z = p0.x + nx * off, p0.y + nz * off
        if in_campus(x, z) and not lamp_barrier.contains(Point(x, z)) and not lamp_hash.near(x, z, 7.5):
            lamp_hash.add(x, z)
            armx, armz = -nx, -nz
            lamps.append([round(x, 1), round(z, 1), round(math.atan2(-armz, armx), 2)])
        d += spacing
        idx += 1
# plaza lamps
for pid in ('qingchun', 'knowledge'):
    pl = next((p for p in plazas if p['id'] == pid), None)
    if not pl:
        continue
    pg = Polygon(pl['outer']).buffer(-4.0)
    if pg.is_empty:
        continue
    if pg.geom_type == 'MultiPolygon':
        pg = max(pg.geoms, key=lambda p: p.area)
    c = pg.centroid
    for ang in range(0, 360, 45 if pid == 'qingchun' else 90):
        rr = 0.78
        # cast to boundary along ray
        a = math.radians(ang)
        tmax = 0
        for k in range(1, 30):
            px = c.x + math.cos(a) * k * 2.0
            pz = c.y + math.sin(a) * k * 2.0
            if pg.contains(Point(px, pz)):
                tmax = k * 2.0
        px, pz = c.x + math.cos(a) * tmax * rr, c.y + math.sin(a) * tmax * rr
        if not lamp_hash.near(px, pz, 5.0):
            lamp_hash.add(px, pz)
            lamps.append([round(px, 1), round(pz, 1), round(math.atan2(-(c.y - pz), c.x - px), 2)])
log('lamps', len(lamps))

# ----------------------------------------------------------------------------
# Distant city blocks (context skyline)
# ----------------------------------------------------------------------------
city_blocks = []
rng_city = random.Random(9527)
road_buf_city = unary_union([LineString(r['path']).buffer(7.0) for r in roads if r['cls'] in ('primary', 'secondary', 'tertiary', 'unclassified', 'residential')])
city_barrier_geom = unary_union([campus_poly.buffer(170.0), water_exp.buffer(28.0), all_bld_union.buffer(16.0), road_buf_city, park_union.buffer(6.0)])
city_ok_barrier = prep(city_barrier_geom)
ch = GridHash(38.0)
tries = 0
while len(city_blocks) < 280 and tries < 12000:
    tries += 1
    x = rng_city.uniform(XMIN + 150, XMAX - 150)
    z = rng_city.uniform(ZMIN + 150, ZMAX - 150)
    if city_ok_barrier.contains(Point(x, z)):
        continue
    if ch.near(x, z, 34.0):
        continue
    ch.add(x, z)
    dist = Point(x, z).distance(Point(60, 40))
    if dist > 1250:
        h = rng_city.uniform(10, 26)
    elif dist > 800:
        h = rng_city.uniform(14, 42)
    else:
        h = rng_city.uniform(18, 58)
    w = rng_city.uniform(16, 38)
    d = rng_city.uniform(13, 24)
    rot = rng_city.choice([0.0, 0.22, -0.3, 0.08, 0.5, -0.62, 0.78])
    shade = rng_city.random()
    city_blocks.append([round(x, 1), round(z, 1), round(w, 1), round(d, 1), round(h, 1), round(rot, 2), round(shade, 2)])
log('city blocks', len(city_blocks))

# ----------------------------------------------------------------------------
# Labels & viewpoints metadata (positions refined for UI)
# ----------------------------------------------------------------------------
def bcenter(name):
    bs = find_b(name)
    if not bs:
        return [0, 0]
    fr = bs[0]['frame']
    return [fr['cx'], fr['cz']]


labels = [
    {'id': 'lib', 'text': '江安图书馆', 'x': -41, 'z': 62, 'y': 38, 'kind': 'landmark', 'primary': True, 'maxDist': 2200},
    {'id': 't1', 'text': '第一教学楼 · 启明楼', 'x': -35, 'z': 268, 'y': 33, 'kind': 'building', 'primary': True, 'maxDist': 1700},
    {'id': 'lake', 'text': '明远湖', 'x': -176, 'z': 32, 'y': 3, 'kind': 'water', 'primary': True, 'maxDist': 2400},
    {'id': 'bridge', 'text': '长桥', 'x': -120, 'z': 196, 'y': 8, 'kind': 'landmark', 'primary': True, 'maxDist': 1500},
    {'id': 'wh', 'text': '水上报告厅 · 启智楼', 'x': 396, 'z': 190, 'y': 29, 'kind': 'landmark', 'primary': True, 'maxDist': 1700},
    {'id': 'admin', 'text': '明远楼 · 行政楼', 'x': 231, 'z': 347, 'y': 46, 'kind': 'landmark', 'primary': True, 'maxDist': 2000},
    {'id': 'complex', 'text': '综合楼 · 易明楼', 'x': 243, 'z': 308, 'y': 31, 'kind': 'building', 'primary': False, 'maxDist': 1200},
    {'id': 'lab2', 'text': '水明楼 · 第二实验楼', 'x': 133, 'z': -66, 'y': 29, 'kind': 'building', 'primary': False, 'maxDist': 1200},
    {'id': 'law', 'text': '法学院', 'x': 387, 'z': -263, 'y': 31, 'kind': 'building', 'primary': False, 'maxDist': 1200},
    {'id': 'wk', 'text': '文襄楼 · 文科楼群', 'x': 492, 'z': -350, 'y': 30, 'kind': 'building', 'primary': False, 'maxDist': 1150},
    {'id': 'arch', 'text': '筑景楼 · 建环学院', 'x': -17, 'z': -176, 'y': 28, 'kind': 'building', 'primary': False, 'maxDist': 1200},
    {'id': 'art', 'text': '翰雅楼 · 艺术学院', 'x': -462, 'z': 155, 'y': 27, 'kind': 'building', 'primary': False, 'maxDist': 1200},
    {'id': 'gym', 'text': '江安体育馆', 'x': 518, 'z': -94, 'y': 36, 'kind': 'landmark', 'primary': True, 'maxDist': 1700},
    {'id': 'pool', 'text': '未来游泳馆', 'x': 603, 'z': -176, 'y': 28, 'kind': 'building', 'primary': False, 'maxDist': 1300},
    {'id': 'stadium', 'text': '第一运动场', 'x': 626, 'z': 65, 'y': 4, 'kind': 'sport', 'primary': True, 'maxDist': 1600},
    {'id': 'stadium2', 'text': '二号运动场', 'x': -297, 'z': 464, 'y': 4, 'kind': 'sport', 'primary': False, 'maxDist': 1300},
    {'id': 'qc', 'text': '青春广场', 'x': -488, 'z': 294, 'y': 3, 'kind': 'plaza', 'primary': True, 'maxDist': 1900},
    {'id': 'kc', 'text': '知识广场', 'x': 72, 'z': 97, 'y': 3, 'kind': 'plaza', 'primary': False, 'maxDist': 800},
    {'id': 'hill', 'text': '不高山', 'x': -602, 'z': -188, 'y': 21, 'kind': 'hill', 'primary': True, 'maxDist': 1800},
    {'id': 'egate', 'text': '东校门', 'x': 687, 'z': -378, 'y': 19, 'kind': 'gate', 'primary': True, 'maxDist': 1800},
    {'id': 'sgate', 'text': '南门', 'x': 133, 'z': 458, 'y': 10, 'kind': 'gate', 'primary': False, 'maxDist': 950},
    {'id': 'life', 'text': '西园生活区', 'x': -742, 'z': 380, 'y': 27, 'kind': 'zone', 'primary': False, 'maxDist': 1300},
    {'id': 'east', 'text': '东园生活区', 'x': 268, 'z': -488, 'y': 27, 'kind': 'zone', 'primary': False, 'maxDist': 1200},
]

gates = [
    {'id': 'eastgate', 'name': '东校门', 'x': 687.0, 'z': -378.0, 'rot': 0.0, 'type': 'arch', 'text': '四川大学'},
    {'id': 'southgate', 'name': '南门', 'x': 133.3, 'z': 458.2, 'rot': 0.0, 'type': 'modern', 'text': '四川大学'},
    {'id': 'swgate', 'name': '西南门', 'x': 156.2, 'z': 542.8, 'rot': 0.0, 'type': 'modern_small', 'text': '江安校区'},
    {'id': 'seg', 'name': '东南门 · 地铁站', 'x': 642.7, 'z': 209.5, 'rot': 0.0, 'type': 'pylon', 'text': '江安校区'},
]

# ----------------------------------------------------------------------------
# Output
# ----------------------------------------------------------------------------
data = {
    'meta': {
        'name': '四川大学江安校区',
        'origin': {'lat': LAT0, 'lon': LON0, 'kx': KX, 'kz': KZ},
        'world': {'xMin': XMIN, 'xMax': XMAX, 'zMin': ZMIN, 'zMax': ZMAX},
        'sources': ['OpenStreetMap contributors (ODbL)', '四川大学官网及海外教育学院公开资料'],
    },
    'boundary': [[round(x, 1), round(z, 1)] for x, z in campus_poly.simplify(0.4).exterior.coords[:-1]],
    'grounds': grounds,
    'waterAreas': [{'id': w['id'], 'name': w['name'], 'kind': w['kind'], 'polys': poly_json(unary_union(w['geoms']), tol=0.6, min_area=8)} for w in water_areas],
    'roads': roads,
    'longBridge': {'name': '长桥', 'decks': [{'pts': north_deck, 'width': 5.8}, {'pts': south_deck, 'width': 5.8}], 'links': link_paths},
    'buildings': buildings,
    'pitches': pitches,
    'plazas': plazas,
    'greens': greens,
    'trees': trees,
    'lotus': lotus,
    'reeds': reeds,
    'lamps': lamps,
    'cityBlocks': city_blocks,
    'labels': labels,
    'gates': gates,
    'hill': hill,
    'waterHall': water_hall,
    'campusCenter': [60.0, 40.0],
}

with open(OUT, 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
size = os.path.getsize(OUT) / 1024.0
log('written', OUT, '%.0f KB' % size)
log('summary', {
    'buildings': len(buildings), 'roads': len(roads), 'trees': len(trees), 'reeds': len(reeds),
    'lotus': len(lotus), 'lamps': len(lamps), 'greens': len(greens), 'cityBlocks': len(city_blocks),
    'plazas': len(plazas), 'pitches': len(pitches),
})
