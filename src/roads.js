import * as THREE from 'three';
import { buildRibbon, buildVerticalRibbon, resamplePolyline, pointAlong, polylineLength, mergeGeos, flatDiscGeo, mulberry32, hashStr, clamp } from './utils.js';
import { canvasTex } from './textures.js';

const texCache = new Map();

function asphaltBase(d, W, H, rnd, base = '#50555a') {
  d.fillStyle = base;
  d.fillRect(0, 0, W, H);
  for (let i = 0; i < 160; i++) {
    d.fillStyle = rnd() < 0.5 ? 'rgba(20,22,24,0.07)' : 'rgba(230,232,235,0.05)';
    d.beginPath();
    d.ellipse(rnd() * W, rnd() * H, 8 + rnd() * 30, 4 + rnd() * 14, rnd() * 3.14, 0, Math.PI * 2);
    d.fill();
  }
  for (let i = 0; i < 1600; i++) {
    d.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.10)';
    d.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 2);
  }
}

function dashedLine(d, x, W, H, color, lw, dash = 150, gap = 106) {
  d.fillStyle = color;
  for (let y = -gap; y < H; y += dash + gap) d.fillRect(x - lw / 2, y, lw, dash);
}

function solidLine(d, x, H, color, lw) {
  d.fillStyle = color;
  d.fillRect(x - lw / 2, 0, lw, H);
}

function roadTexture(kind) {
  if (texCache.has(kind)) return texCache.get(kind);
  const W = 256, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const d = c.getContext('2d');
  const rnd = mulberry32(hashStr('road' + kind) + 3);
  const WHITE = 'rgba(236,234,224,0.82)';
  const YELLOW = 'rgba(226,186,74,0.9)';
  if (kind === 'primary') {
    asphaltBase(d, W, H, rnd, '#4b5055');
    solidLine(d, W * 0.585, H, YELLOW, 4);
    solidLine(d, W * 0.6, H, YELLOW, 4);
    for (const f of [0.35, 0.41, 0.47, 0.53, 0.65, 0.71, 0.77, 0.83]) dashedLine(d, W * f, W, H, WHITE, 4);
    solidLine(d, W * 0.595, H, 'rgba(236,234,224,0.7)', 3);
    d.fillStyle = 'rgba(40,44,46,0.55)';
    d.fillRect(W * 0.47, 0, W * 0.035, H);
    solidLine(d, 8, H, WHITE, 4);
    solidLine(d, W - 8, H, WHITE, 4);
  } else if (kind === 'secondary') {
    asphaltBase(d, W, H, rnd, '#4f5459');
    solidLine(d, W * 0.492, H, YELLOW, 4);
    solidLine(d, W * 0.508, H, YELLOW, 4);
    for (const f of [0.2, 0.33, 0.67, 0.8]) dashedLine(d, W * f, W, H, WHITE, 4);
    solidLine(d, 8, H, WHITE, 4);
    solidLine(d, W - 8, H, WHITE, 4);
  } else if (kind === 'tertiary') {
    asphaltBase(d, W, H, rnd, '#53585c');
    solidLine(d, W * 0.5, H, YELLOW, 5);
    for (const f of [0.27, 0.73]) dashedLine(d, W * f, W, H, WHITE, 4);
    solidLine(d, 8, H, WHITE, 4);
    solidLine(d, W - 8, H, WHITE, 4);
  } else if (kind === 'local') {
    asphaltBase(d, W, H, rnd, '#565b5e');
    dashedLine(d, W * 0.5, W, H, 'rgba(236,234,224,0.6)', 4);
    solidLine(d, 6, H, 'rgba(236,234,224,0.55)', 3);
    solidLine(d, W - 6, H, 'rgba(236,234,224,0.55)', 3);
  } else if (kind === 'service') {
    asphaltBase(d, W, H, rnd, '#5f6467');
    solidLine(d, 5, H, 'rgba(236,234,224,0.35)', 3);
    solidLine(d, W - 5, H, 'rgba(236,234,224,0.35)', 3);
  } else if (kind === 'pedestrian') {
    d.fillStyle = '#c9bda6';
    d.fillRect(0, 0, W, H);
    const tile = 32;
    for (let y = 0; y < H; y += tile) {
      for (let x = 0; x < W; x += tile) {
        const off = (Math.floor(y / tile) % 2) * (tile / 2);
        d.fillStyle = rnd() < 0.5 ? 'rgba(255,248,232,0.16)' : 'rgba(100,84,62,0.10)';
        d.fillRect(x + off, y, tile, tile);
        d.strokeStyle = 'rgba(92,78,58,0.22)';
        d.lineWidth = 1.2;
        d.strokeRect(x + off + 0.5, y + 0.5, tile, tile);
      }
    }
    d.fillStyle = 'rgba(150,120,78,0.5)';
    d.fillRect(10, 0, 8, H);
    d.fillRect(W - 18, 0, 8, H);
    for (let i = 0; i < 250; i++) {
      d.fillStyle = rnd() < 0.5 ? 'rgba(70,58,42,0.06)' : 'rgba(255,250,240,0.07)';
      d.fillRect(rnd() * W, rnd() * H, 4 + rnd() * 20, 2 + rnd() * 4);
    }
  } else {
    d.fillStyle = '#b9b4a7';
    d.fillRect(0, 0, W, H);
    const tile = 26;
    for (let y = 0; y < H; y += tile) {
      for (let x = 0; x < W; x += tile) {
        d.fillStyle = rnd() < 0.5 ? 'rgba(255,250,238,0.14)' : 'rgba(90,84,72,0.09)';
        d.fillRect(x, y, tile, tile);
        d.strokeStyle = 'rgba(90,84,72,0.2)';
        d.lineWidth = 1;
        d.strokeRect(x + 0.5, y + 0.5, tile, tile);
      }
    }
  }
  const t = canvasTex(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  texCache.set(kind, t);
  return t;
}

const matCache = new Map();
function roadMat(kind) {
  if (matCache.has(kind)) return matCache.get(kind);
  const mat = new THREE.MeshStandardMaterial({
    map: roadTexture(kind), roughness: kind === 'pedestrian' || kind === 'footway' ? 0.92 : 0.86,
    metalness: 0.0, envMapIntensity: 0.3,
  });
  mat.name = 'road-' + kind;
  matCache.set(kind, mat);
  return mat;
}

const RAIL_MAT = new THREE.MeshStandardMaterial({ color: '#b8b5ac', roughness: 0.9, side: THREE.DoubleSide });
const BRIDGE_COL_MAT = new THREE.MeshStandardMaterial({ color: '#a9a7a0', roughness: 0.92 });

const CLASS_DEF = {
  primary: { texture: 'primary', y: 0.128, uv: 1 / 16 },
  secondary: { texture: 'secondary', y: 0.124, uv: 1 / 16 },
  tertiary: { texture: 'tertiary', y: 0.12, uv: 1 / 16 },
  unclassified: { texture: 'local', y: 0.116, uv: 1 / 14 },
  residential: { texture: 'local', y: 0.114, uv: 1 / 12 },
  living_street: { texture: 'service', y: 0.112, uv: 1 / 8 },
  service: { texture: 'service', y: 0.11, uv: 1 / 8 },
  pedestrian: { texture: 'pedestrian', y: 0.132, uv: 1 / 6.4 },
  footway: { texture: 'footway', y: 0.108, uv: 1 / 4 },
};

export function buildRoads(scene, data) {
  const group = new THREE.Group();
  group.name = 'roads';
  const buckets = new Map();
  const getBucket = (kind) => {
    if (!buckets.has(kind)) buckets.set(kind, { geos: [], discs: [] });
    return buckets.get(kind);
  };
  const railGeos = [];
  const colGeos = [];

  const roads = data.roads || [];
  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    if (!r.path || r.path.length < 2) continue;
    const def = CLASS_DEF[r.cls] || CLASS_DEF.residential;
    const width = Math.max(2, r.width || 6);
    const bucket = getBucket(def.texture);
    const jitter = (i % 7) * 0.0005;
    const isBridge = !!r.bridge;
    const L = polylineLength(r.path);
    const pts = (isBridge || L > 160) ? resamplePolyline(r.path, 8) : r.path;
    const h = isBridge ? (width >= 24 ? 3.2 : width >= 14 ? 2.4 : width >= 8 ? 1.9 : 1.2) : 0;
    const y0 = def.y + jitter + (isBridge ? 0.01 : 0);
    const yFn = isBridge ? (idx, t) => y0 + h * Math.pow(Math.sin(Math.PI * clamp(t, 0, 1)), 0.55) : () => y0;
    const geo = buildRibbon(pts, width, { yFn, uvScale: def.uv, acrossV: true });
    bucket.geos.push(geo);
    // end discs to close joints / caps
    for (const end of [pts[0], pts[pts.length - 1]]) {
      const ey = isBridge ? y0 : y0 + 0.0012;
      const rad = width / 2 - 0.06;
      const g = flatDiscGeo(end[0], end[1], rad, ey, 14);
      // remap uv so across texture orientation is irrelevant: use tiny span around center
      const uv = g.attributes.uv, pos = g.attributes.position;
      for (let k = 0; k < pos.count; k++) {
        uv.setXY(k, clamp(0.5 + (pos.getX(k) - end[0]) / width, 0, 1), pos.getZ(k) / 16);
      }
      uv.needsUpdate = true;
      bucket.discs.push(g);
    }
    if (isBridge && L > 4) {
      // parapet walls + fascia
      const hw = width / 2 - 0.12;
      for (const side of [1, -1]) {
        const off = side * hw;
        const bottom = (k) => yFn(k, k / (pts.length - 1)) - 0.9;
        const top = (k) => yFn(k, k / (pts.length - 1)) + 1.0;
        railGeos.push(buildVerticalRibbon(pts, off, bottom, top, { uvScale: 0.15 }));
      }
      // support columns
      const nCol = L > 90 ? 3 : L > 36 ? 2 : 1;
      for (let c = 1; c <= nCol; c++) {
        const s = (L * c) / (nCol + 1);
        const p = pointAlong(pts, s);
        const t = clamp(s / L, 0, 1);
        const deckY = y0 + h * Math.pow(Math.sin(Math.PI * t), 0.55);
        const colH = Math.max(0.4, deckY - 0.8);
        const rad = clamp(width * 0.09, 0.9, 2.6);
        const cg = new THREE.CylinderGeometry(rad, rad * 1.08, colH, 14);
        cg.translate(p.x, colH / 2, p.z);
        colGeos.push(cg);
      }
    }
  }

  for (const [kind, b] of buckets) {
    const all = b.geos.concat(b.discs);
    const merged = mergeGeos(all);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, roadMat(kind));
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.name = 'road-' + kind;
    group.add(mesh);
  }
  if (railGeos.length) {
    const m = mergeGeos(railGeos);
    const mesh = new THREE.Mesh(m, RAIL_MAT);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  if (colGeos.length) {
    const m = mergeGeos(colGeos);
    const mesh = new THREE.Mesh(m, BRIDGE_COL_MAT);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  scene.add(group);
  return group;
}
