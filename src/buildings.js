import * as THREE from 'three';
import { M } from './materials.js';
import { getFacade, getRoofMat } from './textures.js';
import { wallGeo, wallsForParts, roofGeo, offsetRing, localRing, boxGeo, hipRoofGeo, xf, Instancer } from './arch.js';
import { mergeGeos, pointInRing, edgeOutward, ringSignedArea, mulberry32 } from './utils.js';
import { CUSTOM_STYLES, buildCustom } from './custom.js';

const bandMats = new Map();
function bandMat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!bandMats.has(key)) {
    bandMats.set(key, new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.9 }, opts)));
  }
  return bandMats.get(key);
}

function localParts(b) {
  return b.parts.map((p) => ({
    o: localRing(b.frame, p.o),
    h: (p.h || []).map((hh) => localRing(b.frame, hh)),
  }));
}

function offsetParts(parts, d) {
  return parts.map((p) => ({
    o: offsetRing(p.o, d, false),
    h: (p.h || []).map((hh) => offsetRing(hh, d, true)),
  }));
}

function mkGroup(b) {
  const g = new THREE.Group();
  g.name = 'bld-' + b.id;
  g.position.set(b.frame.cx, 0, b.frame.cz);
  g.rotation.y = b.frame.rot;
  g.matrixAutoUpdate = false;
  g.updateMatrix();
  return g;
}

function addMesh(g, geo, mat, cast = true, receive = true) {
  if (!geo) return null;
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast; m.receiveShadow = receive; m.matrixAutoUpdate = false;
  g.add(m);
  return m;
}

function bboxOf(ring) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { x0, x1, z0, z1, xm: (x0 + x1) / 2, zm: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 };
}

function equipGeos(pts, y, seed, scale = 1) {
  const geos = [];
  for (let i = 0; i < pts.length; i++) {
    const k = 0.75 + ((i * 37 + seed * 13) % 9) * 0.06;
    const w = 4.6 * k * scale, d = 3.2 * (0.8 + ((i * 7 + seed) % 5) * 0.12) * scale, h = 2.6 * (0.75 + ((i * 11 + seed * 3) % 4) * 0.14) * scale;
    geos.push(boxGeo(w, h, d, pts[i][0], y + h / 2, pts[i][1], ((i * 0.83 + seed * 0.37) % 1.4) - 0.7));
  }
  return geos;
}

function genericBuilding(b, idx) {
  const g = mkGroup(b);
  const fr = b.frame;
  const parts = localParts(b);
  const outer = parts[0].o;
  const info = bboxOf(outer);
  const style = b.style;
  const f = getFacade(style);
  const cfg = f.cfg;
  const H = b.height;
  const roofMat = getRoofMat('flat');
  const bandColor = cfg.cornice || cfg.band || cfg.trim || '#d3c8b4';
  const bMat = bandMat(bandColor);
  const rnd = mulberry32(1000 + idx * 97);

  // walls
  addMesh(g, wallsForParts(parts, 0, H, { bayW: cfg.bayW, floorH: cfg.floorH }), f.mat);

  // plinth
  addMesh(g, wallsForParts(offsetParts(parts, 0.36), 0, 0.95, { uPerMeter: 1 / 6 }), M.stone);

  const isPitched = !!b.pitched && (style === 'faculty' || style === 'canteen' || style === 'generic' || style === 'lowrise');
  const equipPts = [];
  const roofPts = (b.roof || []).map(([x, z]) => {
    const dx = x - fr.cx, dz = z - fr.cz, c = Math.cos(fr.rot), s = Math.sin(fr.rot);
    return [c * dx - s * dz, s * dx + c * dz];
  });
  for (const p of roofPts) {
    if (pointInRing(p[0], p[1], outer)) equipPts.push(p);
  }
  const holes = parts.flatMap((p) => p.h || []);
  const isFree = (x, z) => {
    if (!pointInRing(x, z, outer)) return false;
    for (const hh of holes) if (pointInRing(x, z, hh)) return false;
    return true;
  };

  if (isPitched) {
    // eave band
    addMesh(g, wallGeo(offsetRing(outer, 0.3), H - 0.5, H + 0.25, { uPerMeter: 1 / 8 }), bMat);
    // hipped tile roof
    const rise = Math.min(4.6, Math.max(2.6, Math.min(fr.w, fr.d) * 0.17));
    const roof = hipRoofGeo(fr.w, fr.d, rise, { overhang: 0.95, ridgeFrac: 0.32 });
    addMesh(g, xf(roof, 0, H + 0.25, 0), getRoofMat('tile'));
    // ridge cap
    const ridgeLen = Math.max(0, Math.abs(fr.w - fr.d) * 0.5) + Math.min(fr.w, fr.d) * 0.32 * 0.9;
    const ridge = new THREE.BoxGeometry(ridgeLen, 0.3, 0.55);
    ridge.translate(0, H + 0.25 + rise + 0.1, 0);
    if (fr.d > fr.w) ridge.rotateY(Math.PI / 2);
    addMesh(g, ridge, M.tileDarkRidge);
    // a couple of dormer/chimney boxes
    const nD = 2;
    for (let k = 0; k < nD; k++) {
      const t = (k + 0.5) / nD - 0.5;
      const along = fr.w >= fr.d ? fr.w * t * 0.62 : 0;
      const across = fr.w >= fr.d ? 0 : fr.d * t * 0.62;
      const bx = fr.w >= fr.d ? boxGeo(2.2, 2.6 + rise * 0.5, 2.2, along, H + 0.25 + rise * 0.45, across) :
        boxGeo(2.2, 2.6 + rise * 0.5, 2.2, across, H + 0.25 + rise * 0.45, along);
      addMesh(g, bx, M.brickLight);
    }
    // roof still needs a cap under the tile roof so edges don't show holes
    addMesh(g, roofGeo(parts[0], H + 0.05), roofMat, false);
  } else {
    // parapet band + flat roof
    addMesh(g, wallGeo(offsetRing(outer, 0.26), H - 0.7, H + 0.32, { uPerMeter: 1 / 8 }), bMat);
    addMesh(g, roofGeo(parts[0], H + 0.26), roofMat, false);
    // extra equipment for larger buildings
    if (b.landmark) {
      const extra = [[info.xm + info.w * 0.22, info.zm + info.d * 0.12], [info.xm - info.w * 0.2, info.zm - info.d * 0.16], [info.xm, info.zm + info.d * 0.05]];
      for (const p of extra) if (equipPts.length < 7 && isFree(p[0], p[1])) equipPts.push(p);
    }
  }
  if (equipPts.length) {
    addMesh(g, mergeGeos(equipGeos(equipPts.slice(0, 8), H + 0.28, idx + 1)), M.concreteDark);
  }

  // landmark entrance canopies for brick colleges
  if (b.landmark && !isPitched && style !== 'dorm' && style !== 'tower') {
    // choose boundary edge with outward normal closest to +Z
    let best = null, bs = -1e9;
    for (let i = 0; i < outer.length; i++) {
      const a = outer[i], c = outer[(i + 1) % outer.length];
      const n = edgeOutward(a, c, outer);
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const score = n[1] * 1.0 - Math.abs(n[0]) * 0.5 + Math.min(len, 22) * 0.01;
      if (score > bs) { bs = score; best = { a, c, n, len }; }
    }
    if (best && best.n[1] > 0.35 && best.len > 5) {
      const mx = (best.a[0] + best.c[0]) / 2, mz = (best.a[1] + best.c[1]) / 2;
      const w = Math.min(12.5, best.len * 0.5);
      const ry = Math.atan2(best.n[0], best.n[1]);
      const tx = best.n[1], tz = -best.n[0]; // tangent across canopy
      const cGeo = [
        boxGeo(w, 0.55, 5.0, mx + best.n[0] * 2.3, 4.8, mz + best.n[1] * 2.3, ry),
        boxGeo(w, 0.38, 0.6, mx + best.n[0] * 4.65, 4.6, mz + best.n[1] * 4.65, ry),
      ];
      for (const sgn of [-1, 1]) {
        const px = mx + tx * sgn * w * 0.4 + best.n[0] * 4.0;
        const pz = mz + tz * sgn * w * 0.4 + best.n[1] * 4.0;
        cGeo.push(boxGeo(0.5, 4.6, 0.5, px, 2.35, pz, ry));
      }
      addMesh(g, mergeGeos(cGeo), bandMat('#e6dfd0'));
      // entrance steps
      addMesh(g, mergeGeos([
        boxGeo(w + 1.6, 0.32, 2.4, mx + best.n[0] * 1.6, 0.26, mz + best.n[1] * 1.6, ry),
        boxGeo(w + 2.2, 0.32, 1.6, mx + best.n[0] * 3.2, 0.36, mz + best.n[1] * 3.2, ry),
      ]), M.stoneLight);
    }
  }

  return g;
}

function tagBuilding(group, b, pickables) {
  group.userData.buildingId = b.id;
  group.traverse((o) => {
    if (o.isMesh) {
      o.userData.buildingId = b.id;
      if (pickables) pickables.push(o);
    }
  });
}

function fallbackGroup(b) {
  try { return genericBuilding(b, 0); } catch (e) { return null; }
}

export function buildBuildings(scene, data) {
  const group = new THREE.Group();
  group.name = 'buildings';
  const pickables = [];
  const buildings = data.buildings || [];
  let customCount = 0;
  if (data.waterHall) {
    const lab = buildings.find((b) => b.style === 'laboratory' && b.landmark)
      || buildings.find((b) => b.style === 'laboratory');
    if (lab && !lab.waterHall) lab.waterHall = data.waterHall;
  }
  if (data.pavilion) {
    const t1 = buildings.find((b) => String(b.id) === 'w604436540') || buildings.find((b) => b.style === 'teach1');
    if (t1 && !t1.pavilion) t1.pavilion = data.pavilion;
  }

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    let g = null;
    if (CUSTOM_STYLES.has(b.style)) {
      try {
        g = buildCustom(b);
        customCount++;
      } catch (e) {
        console.warn('custom building failed, falling back to generic:', b.name, b.style, e);
        g = null;
      }
    }
    if (!g) {
      try {
        g = genericBuilding(b, i);
      } catch (e) {
        console.warn('generic building failed:', b.name, b.id, e);
        g = null;
      }
    }
    if (!g) continue;
    group.add(g);
    tagBuilding(g, b, pickables);
  }

  scene.add(group);
  return { group, pickables, customCount, count: buildings.length };
}
