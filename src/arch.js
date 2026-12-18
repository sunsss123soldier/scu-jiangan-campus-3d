import * as THREE from 'three';
import { flatGeoFromPoly, mergeGeos, ringSignedArea, edgeOutward } from './utils.js';

export function toLocal(frame, x, z) {
  const dx = x - frame.cx, dz = z - frame.cz;
  const c = Math.cos(frame.rot), s = Math.sin(frame.rot);
  return [c * dx - s * dz, s * dx + c * dz];
}

export function localRing(frame, ring) {
  return ring.map(([x, z]) => toLocal(frame, x, z));
}

/** Expand (d>0) or shrink (d<0) a ring outward along its own outward normals. */
export function offsetRing(ring, d, invert = false) {
  const n = ring.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = ring[(i - 1 + n) % n], cur = ring[i], next = ring[(i + 1) % n];
    const e1 = edgeOutward(prev, cur, ring);
    const e2 = edgeOutward(cur, next, ring);
    let nx = e1[0] + e2[0], nz = e1[1] + e2[1];
    const nl = Math.hypot(nx, nz);
    if (nl < 1e-4) { nx = e2[0]; nz = e2[1]; } else { nx /= nl; nz /= nl; }
    const dot = Math.max(0.35, nx * e2[0] + nz * e2[1]);
    const k = Math.min(2.0, 1 / dot);
    const dd = invert ? -d : d;
    out.push([cur[0] + nx * d * k, cur[1] + nz * d * k]);
  }
  return out;
}

/** Vertical wall band along a ring. Outward faces visible. flip=true for hole rings. */
export function wallGeo(ring, y0, y1, opts = {}) {
  const { bayW = 3.8, floorH = 3.6, vStart = 0, uOffset = 0, flip = false, uPerMeter = 0 } = opts;
  const h = y1 - y0;
  if (h <= 0.001 || !ring || ring.length < 3) return null;
  const area = ringSignedArea(ring);
  const outPositive = (area >= 0) !== flip;
  const pos = [], uv = [], idx = [];
  let cum = 0;
  const uTile = uPerMeter ? 1 / uPerMeter : bayW * 4;
  const vTile = floorH * 2;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz);
    if (l < 1e-4) continue;
    const base = pos.length / 3;
    pos.push(a[0], y0, a[1], b[0], y0, b[1], a[0], y1, a[1], b[0], y1, b[1]);
    const u0 = (uOffset + cum) / uTile, u1 = (uOffset + cum + l) / uTile;
    const v0 = (y0 - vStart) / vTile, v1 = (y1 - vStart) / vTile;
    uv.push(u0, v0, u1, v0, u0, v1, u1, v1);
    if (outPositive) idx.push(base, base + 3, base + 1, base, base + 2, base + 3);
    else idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
    cum += l;
  }
  if (!idx.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Walls for all parts of a building (outer rings + hole rings). */
export function wallsForParts(parts, y0, y1, opts = {}) {
  const geos = [];
  for (const part of parts) {
    const g = wallGeo(part.o, y0, y1, opts);
    if (g) geos.push(g);
    for (const hole of part.h || []) {
      const gh = wallGeo(hole, y0, y1, Object.assign({}, opts, { flip: true }));
      if (gh) geos.push(gh);
    }
  }
  return mergeGeos(geos);
}

/** Horizontal roof slab from a local part polygon at height y. */
export function roofGeo(part, y) {
  if (!part || !part.o || part.o.length < 3) return null;
  try {
    return flatGeoFromPoly({ o: part.o, h: part.h || [] }, y, 0);
  } catch (e) {
    return null;
  }
}

export function boxGeo(w, h, d, x, y, z, ry = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

export function cylinderGeo(rt, rb, h, x, y, z, seg = 20, open = false) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
  g.translate(x, y + h / 2, z);
  return g;
}

/** Cylinder wall with facade-style UVs (u wraps around, v by height). */
export function cylinderWallGeo(r, y0, y1, opts = {}) {
  const { bayW = 4, floorH = 4, vStart = 0, seg = 28, rTop = r, thetaStart = 0, thetaLen = Math.PI * 2 } = opts;
  const g = new THREE.CylinderGeometry(rTop, r, y1 - y0, seg, 1, true, thetaStart, thetaLen);
  g.translate(0, (y0 + y1) / 2, 0);
  const pos = g.attributes.position, uv = g.attributes.uv;
  const uTile = bayW * 4, vTile = floorH * 2;
  const circ = Math.PI * 2 * ((r + rTop) / 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
    let ang = Math.atan2(x, z);
    if (ang < 0) ang += Math.PI * 2;
    uv.setXY(i, (ang / (Math.PI * 2)) * (circ / uTile), (y - vStart) / vTile);
  }
  uv.needsUpdate = true;
  return g;
}

/** Hip roof over a w x d rectangle, base at y=0, centered on origin, ridge along longer side. */
export function hipRoofGeo(w, d, rise, opts = {}) {
  const { overhang = 0.9, ridgeFrac = 0.34 } = opts;
  const hw = w / 2 + overhang, hd = d / 2 + overhang;
  const pos = [], uv = [];
  const tri = (a, b, c) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const ny = uz * vx - ux * vz;
    let p1 = a, p2 = b, p3 = c;
    if (ny < 0) { p2 = c; p3 = b; }
    for (const p of [p1, p2, p3]) { pos.push(p[0], p[1], p[2]); uv.push(p[0] + p[2] * 0.2, p[2] + p[0] * 0.2); }
  };
  if (w >= d) {
    const r = Math.max(0, (w - d) / 2) + d * ridgeFrac * 0.45;
    const A = [-hw, 0, -hd], B = [hw, 0, -hd], C = [hw, 0, hd], D = [-hw, 0, hd];
    const RL = [-r, rise, 0], RR = [r, rise, 0];
    tri(A, B, RR); tri(A, RR, RL);
    tri(C, D, RL); tri(C, RL, RR);
    tri(D, A, RL);
    tri(B, C, RR);
  } else {
    const r = Math.max(0, (d - w) / 2) + w * ridgeFrac * 0.45;
    const A = [-hw, 0, -hd], B = [hw, 0, -hd], C = [hw, 0, hd], D = [-hw, 0, hd];
    const RN = [0, rise, -r], RS = [0, rise, r];
    tri(A, B, RN);
    tri(C, D, RS);
    tri(B, C, RS); tri(B, RS, RN);
    tri(D, A, RN); tri(D, RN, RS);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

/** Merge arbitrary geometries after applying a transform matrix. */
export function xf(geo, x = 0, y = 0, z = 0, ry = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  const g = geo.clone();
  g.applyMatrix4(m);
  return g;
}

export class Instancer {
  constructor(geo, mat) {
    this.geo = geo;
    this.mat = mat;
    this.items = [];
  }
  add(x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, color = null, rx = 0, rz = 0) {
    this.items.push({ x, y, z, sx, sy, sz, ry, color, rx, rz });
  }
  build(parent, { cast = true, receive = true, name = '' } = {}) {
    const n = this.items.length;
    if (!n) return null;
    const mesh = new THREE.InstancedMesh(this.geo, this.mat, n);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const it = this.items[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rx, it.ry, it.rz);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (it.color) mesh.setColorAt(i, it.color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.name = name;
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  }
}

export function safeMerge(geos) {
  const list = geos.filter((g) => g && g.attributes && g.attributes.position && g.attributes.position.count > 0);
  if (!list.length) return null;
  return mergeGeos(list);
}
