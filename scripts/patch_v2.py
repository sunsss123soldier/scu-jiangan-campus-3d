# -*- coding: utf-8 -*-
"""v2 data patch: correct 水上报告厅 naming, add real pavilion on 一教A, trim 一教A ring."""
import json, os

ROOT = os.path.join(os.path.dirname(__file__), '..')
P = os.path.join(ROOT, 'public', 'data', 'campus.json')
d = json.load(open(P, encoding='utf-8'))

# ---- labels ----
for L in d['labels']:
    if L['id'] == 'wh':
        L['id'] = 'qz'
        L['text'] = '启智楼 · 第一实验楼'
        L['x'], L['z'] = 396, 190
if not any(L['id'] == 'wh2' for L in d['labels']):
    d['labels'].append({'id': 'wh2', 'text': '水上报告厅', 'x': -75.5, 'z': 276.0, 'y': 19,
                        'kind': 'landmark', 'primary': True, 'maxDist': 1700})

# ---- 一教A ring: cut the water wedge around the pavilion ----
for b in d['buildings']:
    if str(b['id']) == 'w604436540':
        ring = b['parts'][0]['o']
        print('old ring', ring)
        new_ring = [[33.4, 197.9], [-77.1, 277.8], [-82.0, 283.5], [-88.0, 285.0], [-95.1, 324.4], [-55.0, 293.2], [39.6, 222.0]]
        b['parts'][0]['o'] = new_ring
        # recompute frame bbox (keep rot)
        xs = [p[0] for p in new_ring]; zs = [p[1] for p in new_ring]
        fr = b['frame']
        fr['cx'] = round((min(xs) + max(xs)) / 2, 1)
        fr['cz'] = round((min(zs) + max(zs)) / 2, 1)
        fr['w'] = round(max(xs) - min(xs), 1)
        fr['d'] = round(max(zs) - min(zs), 1)
        print('new frame', fr)

# ---- pavilion geometry (world coords anchor; built inside 一教A group) ----
d['pavilion'] = {
    'cx': -75.5, 'cz': 277.2, 'angle': 0.845,
    'w': 19.6, 'd': 23.4, 'h': 11.8, 'deck': 1.35,
}

json.dump(d, open(P, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('patched ok; labels:', [(L['id'], L['text']) for L in d['labels'] if L['id'] in ('qz', 'wh2')])
