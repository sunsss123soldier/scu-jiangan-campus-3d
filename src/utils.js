import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function easeInOutQuart(t) {
  return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Shape in XZ plane. ShapeGeometry is later rotated -90deg about X so (x, -z) maps back to (x, z). */
export function shapeFromXZ(outer, holes = []) {
  const shape = new THREE.Shape();
  if (!outer || outer.length < 3) return shape;
  shape.moveTo(outer[0][0], -outer[0][1]);
  for (let i = 1; i < outer.length; i++) shape.lineTo(outer[i][0], -outer[i][1]);
  shape.closePath();
  for (const hole of holes || []) {
    if (!hole || hole.length < 3) continue;
    const path = new THREE.Path();
    path.moveTo(hole[0][0], -hole[0][1]);
    for (let i = 1; i < hole.length; i++) path.lineTo(hole[i][0], -hole[i][1]);
    path.closePath();
    shape.holes.push(path);
  }
  return shape;
}

/** Flat shape mesh geometry in XZ plane at y. */
export function flatGeoFromPoly(poly, y = 0, planarUV = 0) {
  const shape = shapeFromXZ(poly.o, poly.h || []);
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (planarUV) {
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / planarUV, pos.getZ(i) / planarUV);
  } else {
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i), pos.getZ(i));
  }
  uv.needsUpdate = true;
  if (y) geo.translate(0, y, 0);
  geo.computeVertexNormals();
  return geo;
}

export function ringSignedArea(ring) {
  let s = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s * 0.5;
}

/** Outward normal for edge a->b of ring. */
export function edgeOutward(a, b, ring) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const l = Math.hypot(dx, dz) || 1;
  const area = ringSignedArea(ring);
  // A > 0: interior is to the left of edge in (x,z) coordinates; outward = right
  if (area >= 0) return [dz / l, -dx / l];
  return [-dz / l, dx / l];
}

export function polylineLength(points) {
  let s = 0;
  for (let i = 1; i < points.length; i++) s += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return s;
}

export function samplePolyline(points, spacing, fn) {
  let acc = 0, next = 0, idx = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz);
    if (l < 1e-5) continue;
    while (next <= acc + l) {
      const t = (next - acc) / l;
      fn(a[0] + dx * t, a[1] + dz * t, dx / l, dz / l, next);
      next += spacing;
    }
    acc += l;
    idx++;
  }
  return acc;
}

/** Densify / resample a polyline every ~step metres (keeps endpoints). */
export function resamplePolyline(points, step) {
  const out = [];
  const L = polylineLength(points);
  if (L < 1e-4) return points.slice();
  const n = Math.max(1, Math.ceil(L / step));
  let seg = 0, segStart = 0;
  const segLens = [];
  for (let i = 1; i < points.length; i++) {
    const l = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    segLens.push(l);
  }
  for (let k = 0; k <= n; k++) {
    const d = (L * k) / n;
    let acc = 0;
    for (let i = 0; i < segLens.length; i++) {
      if (d <= acc + segLens[i] + 1e-9 || i === segLens.length - 1) {
        const t = segLens[i] > 1e-9 ? clamp((d - acc) / segLens[i], 0, 1) : 0;
        out.push([lerp(points[i][0], points[i + 1][0], t), lerp(points[i][1], points[i + 1][1], t)]);
        break;
      }
      acc += segLens[i];
    }
  }
  return out;
}

export function pointAlong(points, dist) {
  let acc = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz);
    if (dist <= acc + l || i === points.length - 1) {
      const t = l > 1e-9 ? clamp((dist - acc) / l, 0, 1) : 0;
      return { x: a[0] + dx * t, z: a[1] + dz * t, tx: dx / (l || 1), tz: dz / (l || 1) };
    }
    acc += l;
  }
  return { x: points[0][0], z: points[0][1], tx: 1, tz: 0 };
}

/**
 * Ribbon along a polyline in XZ plane. Returns {positions, uvs, indices, normals} with
 * columns: [left, right] per point. yFn(i, t, s) gives height.
 */
export function buildRibbon(points, width, opts = {}) {
  const { y = 0.1, yFn = null, uvScale = 1, acrossV = true, closed = false, miterClamp = 2.2 } = opts;
  const n = points.length;
  const pos = [], uv = [], idx = [];
  const hw = width / 2;
  let cum = 0;
  const left = [], right = [], norms = [];
  const seq = closed ? points.concat([points[0]]) : points;
  const m = seq.length;
  const lens = [0];
  for (let i = 1; i < m; i++) {
    cum += Math.hypot(seq[i][0] - seq[i - 1][0], seq[i][1] - seq[i - 1][1]);
    lens.push(cum);
  }
  const total = cum;
  for (let i = 0; i < m; i++) {
    const prev = i > 0 ? seq[i - 1] : (closed ? seq[m - 2] : null);
    const next = i < m - 1 ? seq[i + 1] : (closed ? seq[1] : null);
    let n1 = null, n2 = null;
    if (prev) {
      const dx = seq[i][0] - prev[0], dz = seq[i][1] - prev[1];
      const l = Math.hypot(dx, dz) || 1;
      n1 = [-dz / l, dx / l];
    }
    if (next) {
      const dx = next[0] - seq[i][0], dz = next[1] - seq[i][1];
      const l = Math.hypot(dx, dz) || 1;
      n2 = [-dz / l, dx / l];
    }
    let nx, nz, scale = 1;
    if (n1 && n2) {
      nx = n1[0] + n2[0];
      nz = n1[1] + n2[1];
      const nl = Math.hypot(nx, nz);
      if (nl < 1e-4) {
        nx = n2[0]; nz = n2[1];
      } else {
        nx /= nl; nz /= nl;
        const dot = nx * n2[0] + nz * n2[1];
        scale = Math.min(miterClamp, 1 / Math.max(0.25, dot));
      }
    } else if (n1) {
      nx = n1[0]; nz = n1[1];
    } else {
      nx = n2[0]; nz = n2[1];
    }
    const ox = nx * hw * scale, oz = nz * hw * scale;
    left.push([seq[i][0] + ox, seq[i][1] + oz]);
    right.push([seq[i][0] - ox, seq[i][1] - oz]);
    norms.push([nx, nz]);
  }
  for (let i = 0; i < m; i++) {
    const s = lens[i];
    const t = total > 0 ? s / total : 0;
    const h = closed && i === m - 1 ? 0 : (yFn ? yFn(i, t, s) : y);
    for (const side of [0, 1]) {
      const p = side === 0 ? left[i] : right[i];
      pos.push(p[0], h, p[1]);
      if (acrossV) uv.push(side, s * uvScale);
      else uv.push(s, side * width * uvScale);
    }
    if (i < m - 1) {
      const a = i * 2, b = i * 2 + 1, c = (i + 1) * 2, d = (i + 1) * 2 + 1;
      // upward-facing winding (normal via cross product)
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // fix normals to mostly up if winding produced downward normals
  const nrm = geo.attributes.normal;
  let ny = 0;
  for (let i = 0; i < nrm.count; i++) ny += nrm.getY(i);
  if (ny < 0) {
    const ia = geo.index.array;
    for (let i = 0; i < ia.length; i += 3) {
      const tmp = ia[i + 1]; ia[i + 1] = ia[i + 2]; ia[i + 2] = tmp;
    }
    geo.computeVertexNormals();
  }
  geo.userData = { left, right, norms, lens, total };
  return geo;
}

/** Extrude a strip along polyline with heights y0..y1 per point -> vertical wall band (used for parapets, bridge fascia). */
export function buildVerticalRibbon(points, offset, yBottomFn, yTopFn, opts = {}) {
  const { closed = false, flip = false, uvScale = 0.25 } = opts;
  const seq = closed ? points.concat([points[0]]) : points;
  const m = seq.length;
  const pos = [], uv = [], idx = [];
  let cum = 0;
  const lens = [0];
  for (let i = 1; i < m; i++) {
    cum += Math.hypot(seq[i][0] - seq[i - 1][0], seq[i][1] - seq[i - 1][1]);
    lens.push(cum);
  }
  for (let i = 0; i < m; i++) {
    const prev = i > 0 ? seq[i - 1] : (closed ? seq[m - 2] : null);
    const next = i < m - 1 ? seq[i + 1] : (closed ? seq[1] : null);
    let n1 = null, n2 = null;
    if (prev) {
      const dx = seq[i][0] - prev[0], dz = seq[i][1] - prev[1];
      const l = Math.hypot(dx, dz) || 1;
      n1 = [-dz / l, dx / l];
    }
    if (next) {
      const dx = next[0] - seq[i][0], dz = next[1] - seq[i][1];
      const l = Math.hypot(dx, dz) || 1;
      n2 = [-dz / l, dx / l];
    }
    let nx, nz;
    if (n1 && n2) {
      nx = (n1[0] + n2[0]) / 2; nz = (n1[1] + n2[1]) / 2;
    } else if (n1) { nx = n1[0]; nz = n1[1]; } else { nx = n2[0]; nz = n2[1]; }
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl; nz /= nl;
    const x = seq[i][0] + nx * offset, z = seq[i][1] + nz * offset;
    const yb = typeof yBottomFn === 'function' ? yBottomFn(i) : yBottomFn;
    const yt = typeof yTopFn === 'function' ? yTopFn(i) : yTopFn;
    pos.push(x, yb, z, x, yt, z);
    uv.push(lens[i] * uvScale, 0, lens[i] * uvScale, 1);
    if (i < m - 1) {
      const a = i * 2, b = i * 2 + 1, c = (i + 1) * 2, d = (i + 1) * 2 + 1;
      if (flip) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Merge simple indexed/non-indexed BufferGeometries (position, normal, uv, optional color). */
export function mergeGeos(geos) {
  const list = geos.filter(Boolean);
  if (!list.length) return null;
  const hasIndex = list.some((g) => g.index);
  const pos = [], nrm = [], uv = [];
  let hasColor = list.every((g) => g.attributes.color);
  const col = [];
  let offset = 0;
  for (const g of list) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    const c = g.attributes.color;
    const count = p.count;
    const idx = g.index ? g.index.array : null;
    // normalize: if indexed, expand via index for simplicity
    if (idx) {
      for (let i = 0; i < idx.length; i++) {
        const vi = idx[i];
        pos.push(p.getX(vi), p.getY(vi), p.getZ(vi));
        if (n) nrm.push(n.getX(vi), n.getY(vi), n.getZ(vi)); else nrm.push(0, 1, 0);
        if (u) uv.push(u.getX(vi), u.getY(vi)); else uv.push(0, 0);
        if (hasColor && c) col.push(c.getX(vi), c.getY(vi), c.getZ(vi)); else if (hasColor) col.push(1, 1, 1);
      }
    } else {
      for (let vi = 0; vi < count; vi++) {
        pos.push(p.getX(vi), p.getY(vi), p.getZ(vi));
        if (n) nrm.push(n.getX(vi), n.getY(vi), n.getZ(vi)); else nrm.push(0, 1, 0);
        if (u) uv.push(u.getX(vi), u.getY(vi)); else uv.push(0, 0);
        if (hasColor && c) col.push(c.getX(vi), c.getY(vi), c.getZ(vi)); else if (hasColor) col.push(1, 1, 1);
      }
    }
    offset += 1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (hasColor) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

/** A flat disc or arbitrary flat polygon geometry (for road joints), normal up. */
export function flatDiscGeo(x, z, radius, y = 0.1, seg = 10) {
  const g = new THREE.CircleGeometry(radius, seg);
  g.rotateX(-Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

/** Transform local [x,z] by a rotation.y rot around (cx,cz). */
export function localXZ(cx, cz, rot, lx, lz) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [cx + c * lx + s * lz, cz - s * lx + c * lz];
}

/** local +X axis in world XZ, local +Z axis in world XZ for rotation.y = rot */
export function frameAxes(rot) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return { ax: [c, -s], az: [s, c] };
}

export function frameToWorld(frame, lx, lz) {
  return localXZ(frame.cx, frame.cz, frame.rot, lx, lz);
}

export function worldToFrame(frame, x, z) {
  const dx = x - frame.cx, dz = z - frame.cz;
  const c = Math.cos(frame.rot), s = Math.sin(frame.rot);
  // inverse of localXZ: rotate around Y by -rot
  return [c * dx - s * dz, s * dx + c * dz];
}

/** Point-in-polygon for ring arrays */
export function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], zi = ring[i][1], xj = ring[j][0], zj = ring[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function formatTime(hours) {
  const h = Math.floor(hours) % 24;
  const m = Math.floor((hours - Math.floor(hours)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Chinese-style number for floors etc. not needed, keep simple */
