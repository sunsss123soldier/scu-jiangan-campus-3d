import * as THREE from 'three';
import { M } from './materials.js';
import { getFacade, getCurtain, getRoofMat, makePlaqueTexture, makeClockTexture } from './textures.js';
import {
  wallsForParts, wallGeo, roofGeo, offsetRing, localRing, toLocal, boxGeo,
  cylinderGeo, cylinderWallGeo, hipRoofGeo, xf, safeMerge, Instancer,
} from './arch.js';
import { mergeGeos, flatGeoFromPoly, samplePolyline, pointInRing, clamp, TAU, ringSignedArea } from './utils.js';

const copperMat = new THREE.MeshStandardMaterial({ color: '#b58f55', roughness: 0.42, metalness: 0.55, envMapIntensity: 1.15 });
const natatoriumMat = new THREE.MeshStandardMaterial({ color: '#b6c8d8', roughness: 0.27, metalness: 0.72, envMapIntensity: 1.3 });
const darkGlassMat = new THREE.MeshStandardMaterial({ color: '#1c3547', roughness: 0.15, metalness: 0.5, envMapIntensity: 1.2 });
const clockMat = new THREE.MeshStandardMaterial({
  map: makeClockTexture(), roughness: 0.5, metalness: 0.1,
  emissive: new THREE.Color('#ffe6b0'), emissiveMap: makeClockTexture(), emissiveIntensity: 0.25,
});
const plaqueMats = new Map();
function plaqueMat(text, opts = {}) {
  const key = text + JSON.stringify(opts);
  if (!plaqueMats.has(key)) {
    plaqueMats.set(key, new THREE.MeshStandardMaterial({
      map: makePlaqueTexture(text, opts), roughness: 0.55, metalness: 0.15,
      emissive: new THREE.Color('#3a2c10'), emissiveIntensity: 0.25,
    }));
  }
  return plaqueMats.get(key);
}

function mkGroup(b, name) {
  const g = new THREE.Group();
  g.name = name || ('bld-' + b.id);
  const fr = b.frame;
  g.position.set(fr.cx, 0, fr.cz);
  g.rotation.y = fr.rot;
  g.matrixAutoUpdate = false;
  g.updateMatrix();
  return g;
}

function addMesh(g, geo, mat, { cast = true, receive = true } = {}) {
  if (!geo) return null;
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast; m.receiveShadow = receive; m.matrixAutoUpdate = false;
  g.add(m);
  return m;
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

function addStyle(g, parts, y0, y1, style, opts = {}) {
  const f = getFacade(style);
  const geo = wallsForParts(parts, y0, y1, Object.assign({ bayW: f.cfg.bayW, floorH: f.cfg.floorH }, opts));
  addMesh(g, geo, f.mat);
  return geo;
}

function bandMat(color) {
  const key = 'band:' + color;
  if (!bandMats.has(key)) bandMats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
  return bandMats.get(key);
}
const bandMats = new Map();

function plaque(g, text, w, h, x, y, z, ry = 0, opts = {}) {
  const geo = new THREE.PlaneGeometry(w, h);
  const m = new THREE.Mesh(geo, plaqueMat(text, opts));
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.matrixAutoUpdate = false;
  m.updateMatrix();
  g.add(m);
  return m;
}

function panelAt(g, w, h, mat, x, y, z, ry = 0, tileW = 16, tileH = 8) {
  const geo = new THREE.PlaneGeometry(w, h);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - 0.5) * (w / tileW) + 0.5, uv.getY(i) * (h / tileH));
  uv.needsUpdate = true;
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = false; m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  m.updateMatrix();
  g.add(m);
  return m;
}

function ringNormalOut(ring, tx, tz) {
  const area = ringSignedArea(ring);
  if (area >= 0) return [tz, -tx];
  return [-tz, tx];
}

function equipmentGeo(pts, y, opts = {}) {
  const { w = 5.2, h = 2.8, d = 3.4, seed = 1 } = opts;
  const geos = [];
  for (let i = 0; i < pts.length; i++) {
    const k = 0.72 + ((i * 37 + seed * 11) % 10) * 0.05;
    const ww = w * k, hh = h * (0.8 + ((i * 13 + seed) % 5) * 0.12), dd = d * (0.8 + ((i * 7 + seed * 3) % 4) * 0.1);
    geos.push(boxGeo(ww, hh, dd, pts[i][0], y + hh / 2, pts[i][1], ((i * 0.7 + seed * 0.3) % 1.2) - 0.6));
  }
  return geos;
}

function bboxOf(ring) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { x0, x1, z0, z1, xm: (x0 + x1) / 2, zm: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 };
}

function pickRoofSpots(parts, cands) {
  const outer = parts[0].o;
  const holes = parts.flatMap((p) => p.h || []);
  const out = [];
  for (const [x, z] of cands) {
    if (!pointInRing(x, z, outer)) continue;
    let inHole = false;
    for (const hh of holes) if (pointInRing(x, z, hh)) { inHole = true; break; }
    if (!inHole) out.push([x, z]);
  }
  return out;
}

function bestCorner(ring, scoreFn) {
  let best = ring[0], bs = -1e18;
  for (const p of ring) { const s = scoreFn(p); if (s > bs) { bs = s; best = p; } }
  const cen = ring.reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length], [0, 0]);
  return { corner: best, centroid: cen };
}

// ===========================================================================
// Library
// ===========================================================================
function buildLibrary(b) {
  const g = mkGroup(b, 'library');
  const P = localRing(b.frame, b.parts[0].o);
  const cx = 1.3, cz = -11.0;
  const sc = (ring, s, ox, oz) => ring.map(([x, z]) => [cx + (x - cx) * s + ox, cz + (z - cz) * s + oz]);
  const t1 = P, t2 = sc(P, 0.85, 0.4, -1.2), t3 = sc(P, 0.69, 0.7, -2.4);
  const fLib = getCurtain('library');
  const fDark = getCurtain('libraryDark');

  // plinth + tier 1
  addMesh(g, wallGeo(offsetRing(t1, 0.65), 0, 1.2, { uPerMeter: 1 / 6 }), M.stone);
  addMesh(g, wallGeo(t1, 1.2, 10.6, { bayW: 4.2, floorH: 3.5 }), fLib.mat);
  addMesh(g, wallGeo(offsetRing(t1, 0.48), 10.6, 12.3, { uPerMeter: 1 / 8 }), M.stoneLight);
  addMesh(g, flatGeoFromPoly({ o: t1, h: [t2] }, 12.32, 0), M.stoneLight, { cast: false });

  // tier 2
  addMesh(g, wallGeo(t2, 12.3, 19.8, { bayW: 4.2, floorH: 3.5 }), fLib.mat);
  addMesh(g, wallGeo(offsetRing(t2, 0.48), 19.8, 21.5, { uPerMeter: 1 / 8 }), M.stoneLight);
  addMesh(g, flatGeoFromPoly({ o: t2, h: [t3] }, 21.52, 0), M.stoneLight, { cast: false });

  // tier 3
  addMesh(g, wallGeo(t3, 21.5, 27.2, { bayW: 4.2, floorH: 3.5 }), fDark.mat);
  addMesh(g, wallGeo(offsetRing(t3, 0.45), 27.2, 28.8, { uPerMeter: 1 / 8 }), M.stoneLight);
  addMesh(g, flatGeoFromPoly({ o: t3, h: [] }, 28.82, 0), getRoofMat('flat'), { cast: false });

  // vertical stone piers on front glazing
  const pierGeo = [];
  for (let x = -38; x <= 44; x += 9.2) pierGeo.push(boxGeo(1.0, 9.6, 0.9, x, 6.0, 36.45));
  addMesh(g, mergeGeos(pierGeo), M.stoneLight);

  // entrance canopy + columns + steps
  addMesh(g, mergeGeos([
    boxGeo(24, 0.7, 6.6, 4, 9.35, 39.7),
    cylinderGeo(0.45, 0.45, 9.0, -6.2, 0.3, 41.9, 14),
    cylinderGeo(0.45, 0.45, 9.0, 14.2, 0.3, 41.9, 14),
    boxGeo(27, 0.36, 5.2, 4, 0.24, 38.9),
    boxGeo(28, 0.36, 3.6, 4, 0.58, 37.9),
    boxGeo(29, 0.36, 2.2, 4, 0.92, 37.1),
  ]), M.stoneLight);
  plaque(g, '江安图书馆', 9.5, 2.2, 4, 11.45, 36.98);

  // roof equipment on tier 3
  const eq = pickRoofSpots([{ o: t3, h: [] }], [[-24, -8], [-27, 2], [22, -22], [-12, 6]]);
  if (eq.length) addMesh(g, mergeGeos(equipmentGeo(eq, 28.82, { w: 4.2, h: 2.2, d: 3.0, seed: 3 })), M.concreteDark);

  // ---- central rotunda + clock tower ----
  const rx = 2.0, rz = -8.0;
  const drumGeo = cylinderWallGeo(9.7, 28.5, 34.6, { bayW: 4.0, floorH: 3.4, seg: 36 });
  drumGeo.translate(rx, 0, rz);
  addMesh(g, drumGeo, fDark.mat);
  const ringGeos = [
    cylinderGeo(11.5, 11.5, 0.9, rx, 28.4, rz, 40),
    cylinderGeo(11.35, 11.35, 1.0, rx, 34.6, rz, 40),
  ];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const r = 10.05;
    ringGeos.push(boxGeo(0.9, 6.0, 0.6, rx + Math.sin(a) * r, 31.55, rz + Math.cos(a) * r, a));
  }
  addMesh(g, mergeGeos(ringGeos), M.stoneLight);
  addMesh(g, mergeGeos([
    cylinderGeo(10.0, 10.0, 0.8, rx, 35.5, rz, 36),
    cylinderGeo(9.8, 9.8, 0.35, rx, 39.2, rz, 36),
  ]), M.stoneLight);
  // dome
  const domeGeo = new THREE.SphereGeometry(9.8, 40, 18, 0, TAU, 0, Math.PI / 2);
  domeGeo.scale(1, 0.5, 1);
  domeGeo.translate(rx, 36.3, rz);
  addMesh(g, domeGeo, copperMat);
  // dome ribs
  const ribGeos = [];
  for (let k = 0; k < 10; k++) {
    const phi = (k / 10) * TAU;
    const pts = [];
    for (let e = 0; e <= 12; e++) {
      const el = (e / 12) * (Math.PI / 2);
      pts.push(new THREE.Vector3(rx + Math.cos(el) * 9.95 * Math.cos(phi), 36.3 + Math.sin(el) * 4.98, rz + Math.cos(el) * 9.95 * Math.sin(phi)));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    ribGeos.push(new THREE.TubeGeometry(curve, 18, 0.17, 6, false));
  }
  addMesh(g, mergeGeos(ribGeos), M.gold);

  // clock tower
  const twr = [];
  const tx0 = rx, tz0 = rz;
  twr.push(boxGeo(5.4, 0.9, 5.4, tx0, 39.9, tz0));
  twr.push(boxGeo(5.0, 5.6, 5.0, tx0, 43.1, tz0));
  twr.push(boxGeo(6.4, 0.6, 6.4, tx0, 46.1, tz0));
  addMesh(g, mergeGeos(twr), M.stoneLight);
  // clock faces (4 sides)
  const csize = 3.75, cy = 43.15, eps = 2.58;
  const faces = [
    [tx0, cy, tz0 + eps, 0], [tx0, cy, tz0 - eps, Math.PI],
    [tx0 + eps, cy, tz0, Math.PI / 2], [tx0 - eps, cy, tz0, -Math.PI / 2],
  ];
  for (const [fx, fy, fz, fry] of faces) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(csize, csize), clockMat);
    m.position.set(fx, fy, fz);
    m.rotation.y = fry;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    g.add(m);
  }
  // pyramid cap + finial
  const capGeo = new THREE.ConeGeometry(4.5, 3.6, 4);
  capGeo.rotateY(Math.PI / 4);
  capGeo.translate(tx0, 46.4 + 1.8, tz0);
  addMesh(g, capGeo, M.tileDark);
  addMesh(g, mergeGeos([
    cylinderGeo(0.22, 0.42, 2.6, tx0, 49.6, tz0, 8),
    new THREE.SphereGeometry(0.62, 12, 10).translate(tx0, 49.6, tz0),
    new THREE.SphereGeometry(0.34, 10, 8).translate(tx0, 52.4, tz0),
  ]), M.gold);

  // ---- glass cylinder tower on the east corner ----
  const gx = 34.0, gz = 10.5;
  const gtWall = cylinderWallGeo(4.9, 1.0, 36.0, { bayW: 3.6, floorH: 3.3, seg: 30 });
  gtWall.translate(gx, 0, gz);
  addMesh(g, gtWall, fLib.mat);
  const gtRings = [cylinderGeo(5.3, 5.3, 0.6, gx, 10.6, gz, 28), cylinderGeo(5.3, 5.3, 0.6, gx, 19.8, gz, 28),
    cylinderGeo(5.3, 5.3, 0.6, gx, 27.4, gz, 28), cylinderGeo(5.55, 5.55, 0.8, gx, 36.0, gz, 28),
    cylinderGeo(4.6, 4.95, 1.0, gx, 0.1, gz, 28)];
  addMesh(g, mergeGeos(gtRings), M.stoneLight);
  const gtDome = new THREE.SphereGeometry(4.9, 28, 12, 0, TAU, 0, Math.PI / 2);
  gtDome.scale(1, 0.52, 1);
  gtDome.translate(gx, 36.8, gz);
  addMesh(g, gtDome, copperMat);
  addMesh(g, mergeGeos([cylinderGeo(0.2, 0.34, 1.8, gx, 39.2, gz, 8), new THREE.SphereGeometry(0.42, 10, 8).translate(gx, 39.3, gz)]), M.gold);

  return g;
}

// ===========================================================================
// Admin tower (明远楼)
// ===========================================================================
function buildAdmin(b) {
  const g = mkGroup(b, 'admin');
  const sq = (h) => [[-h, -h], [h, -h], [h, h], [-h, h]];
  const fAdmin = getFacade('admin');
  const cAdmin = getCurtain('admin');

  // steps / podium
  addMesh(g, mergeGeos([
    boxGeo(39, 0.45, 39, 0, 0.22, 0),
    boxGeo(36.5, 0.45, 36.5, 0, 0.67, 0),
    boxGeo(34, 0.5, 34, 0, 1.15, 0),
    // front stairs
    boxGeo(18, 0.36, 1.3, 0, 1.02, 18.3),
    boxGeo(18, 0.36, 1.3, 0, 0.66, 19.3),
    boxGeo(18, 0.36, 1.3, 0, 0.3, 20.3),
  ]), M.stoneLight);
  // podium storey
  addMesh(g, wallGeo(sq(15.35), 1.4, 6.0, { bayW: fAdmin.cfg.bayW, floorH: fAdmin.cfg.floorH }), fAdmin.mat);
  addMesh(g, mergeGeos([
    boxGeo(32.2, 0.7, 32.2, 0, 6.15, 0),
    boxGeo(32.0, 0.28, 32.0, 0, 5.9, 0),
  ]), M.cream);

  // shaft
  addMesh(g, wallGeo(sq(13.0), 6.4, 27.0, { bayW: fAdmin.cfg.bayW, floorH: fAdmin.cfg.floorH }), fAdmin.mat);
  const cream = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cream.push(boxGeo(2.0, 21.2, 2.0, sx * 13.2, 16.9, sz * 13.2));
  for (const s of [-1, 1]) {
    for (const t of [-6.4, 0, 6.4]) {
      cream.push(boxGeo(1.0, 20.5, 0.55, t, 16.9, s * 13.15));
      cream.push(boxGeo(0.55, 20.5, 1.0, s * 13.15, 16.9, t));
    }
  }
  cream.push(boxGeo(28.2, 0.4, 28.2, 0, 14.6, 0));
  cream.push(boxGeo(28.2, 0.4, 28.2, 0, 22.8, 0));
  cream.push(boxGeo(30.9, 1.1, 30.9, 0, 27.35, 0));
  addMesh(g, mergeGeos(cream), M.cream);
  addMesh(g, mergeGeos([boxGeo(31.2, 0.24, 31.2, 0, 27.95, 0), boxGeo(29.0, 0.2, 29.0, 0, 14.6, 0)]), M.gold);

  // belvedere
  addMesh(g, wallGeo(sq(9.8), 28.4, 32.8, { bayW: 4.2, floorH: 4.4 }), cAdmin.mat);
  const belv = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) belv.push(boxGeo(1.0, 4.4, 1.0, sx * 10.05, 30.6, sz * 10.05));
  for (const t of [-3.4, 3.4]) {
    for (const s of [-1, 1]) {
      belv.push(boxGeo(0.8, 4.4, 0.7, t, 30.6, s * 10.05));
      belv.push(boxGeo(0.7, 4.4, 0.8, s * 10.05, 30.6, t));
    }
  }
  belv.push(boxGeo(23.6, 0.9, 23.6, 0, 33.25, 0));
  addMesh(g, mergeGeos(belv), M.cream);
  addMesh(g, boxGeo(23.9, 0.22, 23.9, 0, 33.82, 0), M.gold);

  // lower eave roof
  addMesh(g, xf(hipRoofGeo(22.2, 22.2, 2.5, { overhang: 2.1, ridgeFrac: 0 }), 0, 33.9, 0), M.tileDark);

  // upper tower + roof
  addMesh(g, wallGeo(sq(5.5), 34.8, 38.2, { bayW: 4.2, floorH: 4.4 }), cAdmin.mat);
  const up = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) up.push(boxGeo(0.9, 3.6, 0.9, sx * 5.7, 36.5, sz * 5.7));
  up.push(boxGeo(14.4, 0.75, 14.4, 0, 38.55, 0));
  addMesh(g, mergeGeos(up), M.cream);
  addMesh(g, xf(hipRoofGeo(12.6, 12.6, 3.5, { overhang: 1.9, ridgeFrac: 0 }), 0, 38.9, 0), M.tileDark);
  // gold corners on upper eave
  const tips = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) tips.push(boxGeo(0.7, 0.7, 0.7, sx * 7.6, 39.25, sz * 7.6, Math.PI / 4));
  addMesh(g, mergeGeos(tips), M.gold);
  addMesh(g, mergeGeos([
    new THREE.SphereGeometry(0.95, 14, 10).translate(0, 42.85, 0),
    cylinderGeo(0.2, 0.42, 2.6, 0, 43.4, 0, 8),
    new THREE.SphereGeometry(0.36, 10, 8).translate(0, 46.25, 0),
  ]), M.gold);

  // portico on +Z
  const port = [];
  for (const x of [-6.3, -2.1, 2.1, 6.3]) {
    port.push(cylinderGeo(0.62, 0.72, 9.2, x, 1.4, 18.9, 16));
    port.push(boxGeo(1.7, 0.5, 1.7, x, 1.65, 18.9));
    port.push(boxGeo(1.6, 0.45, 1.6, x, 10.75, 18.9));
  }
  port.push(boxGeo(18.6, 1.1, 6.4, 0, 11.45, 18.2));
  addMesh(g, mergeGeos(port), M.cream);
  addMesh(g, boxGeo(18.9, 0.25, 6.7, 0, 11.95, 18.2), M.gold);
  addMesh(g, xf(hipRoofGeo(17.4, 5.4, 1.7, { overhang: 0.8, ridgeFrac: 0.25 }), 0, 12.15, 18.2), M.tileDark);
  plaque(g, '明远楼', 7.2, 2.0, 0, 10.3, 21.15);

  return g;
}

// ===========================================================================
// First teaching building cluster (启明楼 A/B/C/D)
// ===========================================================================
function buildTeach1(b) {
  const g = mkGroup(b, 'teach1-' + b.name);
  const parts = localParts(b);
  const outer = parts[0].o;
  const info = bboxOf(outer);
  const isD = /D/.test(b.name);
  const H = b.height;         // 27
  const wallTop = H - 0.7;    // 26.3
  const fT1 = getFacade('teach1');

  // plinth
  addMesh(g, wallGeo(offsetRing(outer, 0.65), 0, 1.15, { uPerMeter: 1 / 6 }), M.stone);
  if (isD) {
    addStyle(g, parts, 1.15, 5.7, 'faculty');
    addStyle(g, parts, 5.7, wallTop, 'teach1');
    addMesh(g, wallGeo(offsetRing(outer, 0.2), 5.7, 6.15, { uPerMeter: 1 / 8 }), M.stoneLight);
  } else {
    addStyle(g, parts, 1.15, wallTop, 'teach1');
  }

  // roof + parapet
  addMesh(g, wallGeo(offsetRing(outer, 0.35), wallTop - 0.3, H + 0.15, { uPerMeter: 1 / 8 }), M.whiteBright);
  addMesh(g, roofGeo(parts[0], wallTop + 0.12), getRoofMat('flat'), { cast: false });

  // 3D white fins
  const closed = outer.concat([outer[0]]);
  const finBottom = isD ? 6.4 : 5.0;
  const finTop = H + 0.55;
  const fh = finTop - finBottom;
  const fins = new Instancer(new THREE.BoxGeometry(0.24, 1, 0.62), M.whiteBright);
  samplePolyline(closed, 2.85, (x, z, tx, tz) => {
    const [nx, nz] = ringNormalOut(outer, tx, tz);
    fins.add(x + nx * 0.3, finBottom + fh / 2, z + nz * 0.3, 1, fh, 1, Math.atan2(nx, nz));
  });
  fins.build(g, { name: 'fins' });

  // yellow piers
  const pierH = H + 1.5;
  const piers = new Instancer(new THREE.BoxGeometry(1.35, 1, 1.0), M.yellow);
  samplePolyline(closed, 14.2, (x, z, tx, tz) => {
    const [nx, nz] = ringNormalOut(outer, tx, tz);
    piers.add(x + nx * 0.42, 0.9 + pierH / 2, z + nz * 0.42, 1, pierH, 1, Math.atan2(nx, nz));
  });
  piers.build(g, { name: 'piers' });

  // yellow glass stair tower near the best corner
  const { corner, centroid } = bestCorner(outer, p => p[0] * 0.6 + p[1]);
  const tx = corner[0] * 0.74 + centroid[0] * 0.26;
  const tz = corner[1] * 0.74 + centroid[1] * 0.26;
  const fY = getCurtain('stairsYellow');
  const tower = cylinderWallGeo(3.3, 0.8, H + 1.4, { bayW: 3.2, floorH: 4.2, seg: 26 });
  tower.translate(tx, 0, tz);
  addMesh(g, tower, fY.mat);
  const tr = [
    cylinderGeo(3.62, 3.62, 0.55, tx, 6.9, tz, 24),
    cylinderGeo(3.62, 3.62, 0.55, tx, 15.5, tz, 24),
    cylinderGeo(3.62, 3.62, 0.55, tx, 24.1, tz, 24),
    cylinderGeo(3.8, 3.8, 0.55, tx, H + 1.4, tz, 24),
  ];
  addMesh(g, mergeGeos(tr), M.whiteBright);
  const cap = new THREE.SphereGeometry(3.3, 20, 8, 0, TAU, 0, Math.PI / 2);
  cap.scale(1, 0.34, 1);
  cap.translate(tx, H + 1.95, tz);
  addMesh(g, cap, M.silverSoft);

  // roof equipment
  const cands = [];
  for (const fx of [0.2, 0.36, 0.52, 0.68, 0.82]) {
    cands.push([info.x0 + info.w * fx, info.zm + (fx % 0.2 < 0.1 ? -1.5 : 2.0)]);
    cands.push([info.x0 + info.w * (fx - 0.06), info.zm - 5.5]);
  }
  const spots = pickRoofSpots(parts, cands).slice(0, 6);
  if (spots.length) addMesh(g, mergeGeos(equipmentGeo(spots, wallTop + 0.12, { w: 4.8, h: 2.5, d: 3.0, seed: 5 })), M.concreteDark);

  // 水上报告厅：一教A座西南端探入明远湖的方形湖心厅
  if (b.pavilion) addWaterPavilion(g, b, b.pavilion);

  return g;
}

// Square lake pavilion (水上报告厅) attached to the SW end of 一教A
function addWaterPavilion(g, b, Pv) {
  const fr = b.frame;
  const aL = toLocal(fr, Pv.cx, Pv.cz);
  const pv = new THREE.Group();
  pv.name = 'water-pavilion';
  pv.position.set(aL[0], 0, aL[1]);
  pv.rotation.y = Pv.angle - fr.rot;
  pv.matrixAutoUpdate = false;
  pv.updateMatrix();
  g.add(pv);

  const W = Pv.w, D = Pv.d;
  const hw = W / 2, hd = D / 2;
  const deck = Pv.deck;                 // 1.35
  const deckTop = 3.05;                 // top of solid base storey
  const roofY = 11.75;                  // underside of roof slab
  const ox = hw + 1.7, oz = hd + 1.7;   // roof half extents
  const fGlass = getCurtain('glass');

  // masonry plinth rising out of the lake
  addMesh(pv, boxGeo(W + 4.2, deck + 0.7, D + 4.2, 0, deck - (deck + 0.7) / 2, 0), M.stone);

  // solid white base storey
  addMesh(pv, boxGeo(W + 0.5, deckTop - deck, D + 0.5, 0, deck + (deckTop - deck) / 2, 0), M.stoneLight);

  // glazing on the three water-facing sides
  const gh = roofY - deckTop - 0.05;
  const gy = deckTop + gh / 2;
  panelAt(pv, W - 0.9, gh, fGlass.mat, 0, gy, hd + 0.28, 0, 16, 8);            // +z (SW, lakefront steps)
  panelAt(pv, W - 0.9, gh, fGlass.mat, 0, gy, -hd - 0.28, Math.PI, 16, 8);    // -z (NE, open lake)
  panelAt(pv, D - 0.9, gh, fGlass.mat, -hw - 0.28, gy, 0, -Math.PI / 2, 16, 8); // -x (NW, open lake)

  // white square piers
  const piers = [];
  const px = [-hw + 0.42, -hw * 0.5, 0, hw * 0.5, hw - 0.42];
  const pz = [-hd + 0.42, -hd * 0.5, 0, hd * 0.5, hd - 0.42];
  for (const x of px) {
    piers.push(boxGeo(0.85, roofY - deck + 0.2, 0.85, x, deck + (roofY - deck + 0.2) / 2, hd + 0.26));
    piers.push(boxGeo(0.85, roofY - deck + 0.2, 0.85, x, deck + (roofY - deck + 0.2) / 2, -hd - 0.26));
  }
  for (const z of pz) {
    piers.push(boxGeo(0.85, roofY - deck + 0.2, 0.85, -hw - 0.26, deck + (roofY - deck + 0.2) / 2, z));
  }
  addMesh(pv, mergeGeos(piers), M.whiteBright);

  // shared end wall toward the teaching building (+x) with a glazed portal
  addMesh(pv, boxGeo(0.5, roofY - deck, D + 0.5, hw + 0.2, deck + (roofY - deck) / 2, 0), M.white);
  addMesh(pv, boxGeo(0.16, 4.2, 6.2, hw + 0.5, deck + 2.2, 0), darkGlassMat, { cast: false });
  addMesh(pv, mergeGeos([
    boxGeo(0.4, 4.5, 0.38, hw + 0.5, deck + 2.25, -3.3),
    boxGeo(0.4, 4.5, 0.38, hw + 0.5, deck + 2.25, 3.3),
    boxGeo(0.5, 0.42, 7.2, hw + 0.5, deck + 4.55, 0),
  ]), M.whiteBright);

  // head beam + deep floating roof
  addMesh(pv, boxGeo(W + 1.1, 0.75, D + 1.1, 0, (roofY - 0.75 + roofY) / 2, 0), M.whiteBright);
  addMesh(pv, boxGeo(W + 3.4, 1.3, D + 3.4, 0, roofY + 0.65, 0), M.white);
  const par = [
    boxGeo(W + 3.4, 0.85, 0.5, 0, roofY + 1.3 + 0.42, oz - 0.25),
    boxGeo(W + 3.4, 0.85, 0.5, 0, roofY + 1.3 + 0.42, -oz + 0.25),
    boxGeo(0.5, 0.85, D + 3.4 - 1.0, ox - 0.25, roofY + 1.3 + 0.42, 0),
    boxGeo(0.5, 0.85, D + 3.4 - 1.0, -ox + 0.25, roofY + 1.3 + 0.42, 0),
  ];
  addMesh(pv, mergeGeos(par), M.stoneLight);
  addMesh(pv, boxGeo(W + 2.3, 0.12, D + 2.3, 0, roofY + 1.3 + 0.06, 0), M.stoneWarm, { cast: false });

  // rooftop lantern, skylight and vents
  const topY = roofY + 1.36;
  addMesh(pv, boxGeo(5.6, 2.6, 4.0, -5.2, topY + 1.3, -8.2), M.redBrick);
  addMesh(pv, boxGeo(6.4, 0.3, 4.8, -5.2, topY + 2.75, -8.2), M.whiteBright);
  addMesh(pv, boxGeo(7.4, 0.22, 2.9, 3.4, topY + 0.13, -8.4), M.whiteBright);
  addMesh(pv, boxGeo(6.9, 0.55, 2.4, 3.4, topY + 0.45, -8.4), darkGlassMat, { cast: false });
  addMesh(pv, mergeGeos([
    boxGeo(1.7, 1.1, 1.3, 6.8, topY + 0.55, 5.6),
    boxGeo(1.3, 0.9, 1.2, -6.4, topY + 0.45, 6.8),
    boxGeo(1.1, 0.7, 1.1, 0.4, topY + 0.35, 4.2),
  ]), M.silverSoft);

  // lakefront steps (+z) and small entrance canopy
  const steps = [];
  for (let i = 0; i < 4; i++) {
    steps.push(boxGeo(13 + i * 0.7, 0.32, 1.35, 0, deck - 0.3 * (i + 1) - 0.16, hd + 2.1 + i * 1.2 + 0.6));
  }
  addMesh(pv, mergeGeos(steps), M.stoneLight);
  addMesh(pv, mergeGeos([
    boxGeo(8.4, 0.34, 3.4, 0, deck + 3.42, hd + 2.9),
    cylinderGeo(0.24, 0.24, 3.5, -3.7, deck + 1.75, hd + 4.2, 12),
    cylinderGeo(0.24, 0.24, 3.5, 3.7, deck + 1.75, hd + 4.2, 12),
  ]), M.whiteBright);

  // plaques on the lake facades
  plaque(pv, '水上报告厅', 8.8, 1.9, 0, roofY + 0.65, oz + 0.06, 0);
  plaque(pv, '水上报告厅', 8.8, 1.9, -ox - 0.06, roofY + 0.65, 0, -Math.PI / 2);

  return pv;
}

// ===========================================================================
// Laboratory (第一实验楼 · 启智楼)
// ===========================================================================
function buildLaboratory(b) {
  const g = mkGroup(b, 'laboratory');
  const fr = b.frame;
  const parts = localParts(b);
  const outer = parts[0].o;

  // base
  addMesh(g, wallsForParts(offsetParts(parts, 0.45), 0, 0.95, { uPerMeter: 1 / 6 }), M.stone);
  addStyle(g, parts, 0.0, 8.8, 'redbrick');
  addMesh(g, wallsForParts(offsetParts(parts, 0.34), 8.8, 9.75, { uPerMeter: 1 / 8 }), M.stoneLight);
  // upper
  addStyle(g, parts, 9.75, 22.3, 'laboratory');
  addMesh(g, wallsForParts(offsetParts(parts, 0.42), 22.3, 23.45, { uPerMeter: 1 / 8 }), M.whiteBright);
  addMesh(g, roofGeo(parts[0], 23.42), getRoofMat('flat'), { cast: false });

  // rooftop units
  const info = bboxOf(outer);
  const cands = [[-80, 5], [-55, -18], [70, 0], [105, 22], [20, -22], [-20, 24]];
  const spots = pickRoofSpots(parts, cands);
  if (spots.length) addMesh(g, mergeGeos(equipmentGeo(spots, 23.42, { w: 5.4, h: 2.6, d: 3.6, seed: 7 })), M.concreteDark);

  // ---- water hall ----
  const A = b.waterHall || { anchor: [381, 196.9], tangent: [-0.608, -0.794], outward: [-0.79, 0.622], halfWidth: 16.5, depth: 15, y: 11.6, height: 9.4 };
  const aL = toLocal(fr, A.anchor[0], A.anchor[1]);
  const c = Math.cos(fr.rot), s = Math.sin(fr.rot);
  const rotVec = (vx, vz) => [c * vx - s * vz, s * vx + c * vz];
  const T = rotVec(A.tangent[0], A.tangent[1]);
  const hw = A.halfWidth, dep = A.depth, wy = A.y, whh = A.height;
  const wh = new THREE.Group();
  wh.name = 'water-hall';
  wh.position.set(aL[0], 0, aL[1]);
  wh.rotation.y = Math.atan2(-T[1], T[0]);
  wh.matrixAutoUpdate = false;
  wh.updateMatrix();
  g.add(wh);

  // pool (in lab-local coords)
  if (A.pool && A.pool.length >= 3) {
    const poolL = A.pool.map(([x, z]) => toLocal(fr, x, z));
    try {
      const pg = flatGeoFromPoly({ o: poolL, h: [] }, 0.14, 0);
      const pm = addMesh(g, pg, M.waterPool, { cast: false });
      if (pm) pm.renderOrder = 2;
    } catch (e) { /* ignore */ }
    const rim = [];
    for (let i = 0; i < poolL.length; i++) {
      const p0 = poolL[i], p1 = poolL[(i + 1) % poolL.length];
      const dx = p1[0] - p0[0], dz = p1[1] - p0[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      rim.push(boxGeo(len + 0.6, 0.42, 0.65, (p0[0] + p1[0]) / 2, 0.2, (p0[1] + p1[1]) / 2, Math.atan2(-dz, dx)));
    }
    addMesh(g, mergeGeos(rim), M.stoneLight);
  }

  // box slabs
  const zc = -dep / 2;
  addMesh(wh, mergeGeos([
    boxGeo(hw * 2 + 0.8, 0.75, dep + 0.9, 0, wy + 0.375, zc - 0.1),
    boxGeo(hw * 2 + 0.8, 0.95, dep + 0.9, 0, wy + whh - 0.475, zc - 0.1),
    boxGeo(hw * 2 + 2.0, 0.34, dep + 2.1, 0, wy + whh + 0.25, zc - 0.15),
  ]), M.whiteBright);

  // glass end face (toward -Z = water)
  const fGlass = getCurtain('glass');
  panelAt(wh, hw * 2 - 0.5, whh - 1.2, fGlass.mat, 0, wy + whh / 2 - 0.05, -dep - 0.06, Math.PI, 16, 8);
  // mullions on end face
  const mul = [];
  for (let i = -2; i <= 2; i++) mul.push(boxGeo(0.34, whh - 0.9, 0.42, i * (hw * 2 - 0.9) / 5, wy + whh / 2 - 0.05, -dep - 0.16));
  addMesh(wh, mergeGeos(mul), M.whiteBright);
  // side glass bands
  panelAt(wh, dep - 1.6, whh - 2.2, fGlass.mat, hw + 0.06, wy + whh / 2 - 0.1, zc, Math.PI / 2, 16, 8);
  panelAt(wh, dep - 1.6, whh - 2.2, fGlass.mat, -hw - 0.06, wy + whh / 2 - 0.1, zc, -Math.PI / 2, 16, 8);
  // white vertical ribs on sides
  const ribs = [];
  for (const sx of [-1, 1]) {
    for (let i = 0; i <= 4; i++) ribs.push(boxGeo(0.62, whh + 0.4, 0.85, sx * (hw + 0.16), wy + whh / 2 + 0.1, -0.4 - i * (dep - 0.8) / 4));
  }
  for (const sx of [-1, 1]) for (const sz of [0, -dep]) ribs.push(boxGeo(0.95, whh + 0.3, 0.95, sx * (hw + 0.06), wy + whh / 2, sz));
  addMesh(wh, mergeGeos(ribs), M.whiteBright);

  // pilotis
  const cols = [];
  for (const px of [-12.2, -4.1, 4.1, 12.2]) {
    cols.push(cylinderGeo(0.72, 0.78, wy + 0.2, px, 0, -dep + 2.4, 16));
  }
  cols.push(cylinderGeo(0.62, 0.68, wy + 0.2, -hw + 1.6, 0, 1.4, 14));
  cols.push(cylinderGeo(0.62, 0.68, wy + 0.2, hw - 1.6, 0, 1.4, 14));
  addMesh(wh, mergeGeos(cols), M.whiteBright);
  // slab under box at pilotis
  addMesh(wh, boxGeo(hw * 2 + 0.4, 0.6, dep + 0.5, 0, wy - 0.3, zc), M.white);

  // yellow glass stair tower at the junction
  const stx = hw + 3.2, stz = 0.8, str = 3.5;
  const fY = getCurtain('stairsYellow');
  const stWall = cylinderWallGeo(str, 0.3, 26.5, { bayW: 3.3, floorH: 4.3, seg: 28 });
  stWall.translate(stx, 0, stz);
  addMesh(wh, stWall, fY.mat);
  addMesh(wh, mergeGeos([
    cylinderGeo(str + 0.35, str + 0.35, 0.6, stx, 8.9, stz, 26),
    cylinderGeo(str + 0.35, str + 0.35, 0.6, stx, 17.3, stz, 26),
    cylinderGeo(str + 0.55, str + 0.55, 0.7, stx, 26.5, stz, 26),
  ]), M.whiteBright);
  const stCap = new THREE.SphereGeometry(str, 22, 8, 0, TAU, 0, Math.PI / 2);
  stCap.scale(1, 0.36, 1);
  stCap.translate(stx, 27.2, stz);
  addMesh(wh, stCap, M.silverSoft);

  // plaque facing the pool
  plaque(wh, '启智楼', 8.6, 2.0, 0, wy + whh - 0.55, -dep - 0.62, Math.PI);

  return g;
}

// ===========================================================================
// Gymnasium (江安体育馆)
// ===========================================================================
function buildGym(b) {
  const g = mkGroup(b, 'gym');
  const outer = localRing(b.frame, b.parts[0].o);
  addMesh(g, wallGeo(offsetRing(outer, 0.8), 0, 1.0, { uPerMeter: 1 / 6 }), M.stone);
  addStyle(g, [{ o: outer }], 0.0, 8.6, 'gym');
  addMesh(g, wallGeo(offsetRing(outer, 0.25), 8.6, 10.9, { uPerMeter: 1 / 8 }), M.whiteBright);

  // clerestory glass band
  const fGlass = getCurtain('glass');
  addMesh(g, wallGeo(offsetRing(outer, 0.55), 10.9, 13.2, { bayW: 4.2, floorH: 4.2 }), fGlass.mat);
  addMesh(g, wallGeo(offsetRing(outer, 1.0), 13.2, 14.1, { uPerMeter: 1 / 8 }), M.silverSoft);
  addMesh(g, roofGeo({ o: offsetRing(outer, 0.4) }, 13.3), getRoofMat('flat'), { cast: false });

  // dome
  const dcx = 6.0, dcz = -8.5, rx = 52.5, rz = 49.0, baseY = 13.3, domeH = 15.6;
  const dome = new THREE.SphereGeometry(1, 56, 22, 0, TAU, 0, Math.PI / 2);
  dome.scale(rx, domeH, rz);
  dome.translate(dcx, baseY, dcz);
  const dm = addMesh(g, dome, M.silver);
  if (dm) dm.material.side = THREE.FrontSide;

  // ribs
  const ribGeos = [];
  for (let k = 0; k < 8; k++) {
    const phi = (k / 8) * Math.PI + Math.PI / 8;
    const pts = [];
    for (let e = 0; e <= 16; e++) {
      const a = (e / 16) * (Math.PI / 2);
      pts.push(new THREE.Vector3(dcx + Math.cos(a) * Math.cos(phi) * (rx + 0.35), baseY + Math.sin(a) * (domeH + 0.35), dcz + Math.cos(a) * Math.sin(phi) * (rz + 0.35)));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    ribGeos.push(new THREE.TubeGeometry(curve, 26, 0.26, 6, false));
  }
  for (const el of [0.42, 0.86, 1.2]) {
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const phi = (i / 40) * TAU;
      pts.push(new THREE.Vector3(dcx + Math.cos(el) * Math.cos(phi) * (rx + 0.3), baseY + Math.sin(el) * (domeH + 0.3), dcz + Math.cos(el) * Math.sin(phi) * (rz + 0.3)));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    ribGeos.push(new THREE.TubeGeometry(curve, 64, 0.2, 6, true));
  }
  addMesh(g, mergeGeos(ribGeos), M.silverDark);
  // apex crown
  addMesh(g, mergeGeos([
    cylinderGeo(3.0, 3.5, 0.8, dcx, baseY + domeH - 0.15, dcz, 24),
    cylinderGeo(0.25, 0.5, 2.2, dcx, baseY + domeH + 0.6, dcz, 8),
  ]), M.silverDark);

  // entrance porch on +Z
  const ez = 44.2;
  addMesh(g, mergeGeos([
    boxGeo(28, 0.8, 8.4, 8, 8.6, ez + 4.0),
    boxGeo(28, 0.5, 8.4, 8, 0.25, ez + 4.0),
    boxGeo(28, 0.5, 2.6, 8, 0.75, ez + 7.3),
    boxGeo(28, 0.5, 2.6, 8, 1.25, ez + 8.3),
  ]), M.whiteBright);
  const pcols = [];
  for (const px of [-3.5, 8, 19.5]) pcols.push(new THREE.CylinderGeometry(0.42, 0.62, 8.4, 14).translate(px, 4.4, ez + 7.8));
  addMesh(g, mergeGeos(pcols), M.silver);
  panelAt(g, 24, 7.2, fGlass.mat, 8, 4.4, ez + 0.25, Math.PI, 16, 8);
  plaque(g, '江安体育馆', 10.5, 2.2, 8, 8.7, ez + 8.28);

  return g;
}

// ===========================================================================
// Natatorium (未来游泳馆)
// ===========================================================================
function vaultCapGeo(xs, zPos, r, h, y0, facing) {
  // facing: +1 => normal +Z, -1 => normal -Z
  const pos = [], uv = [], idx = [];
  const N = 20;
  pos.push(xs, y0, zPos); uv.push(xs / 8, (y0 - y0) / 4);
  for (let i = 0; i <= N; i++) {
    const th = (i / N) * Math.PI;
    const x = xs + Math.cos(th) * r, y = y0 + Math.sin(th) * h;
    pos.push(x, y, zPos);
    uv.push(x / 8, (y - y0 + 11) / 4);
  }
  pos.push(xs, y0, zPos); // bottom right corner placeholder? handled by closing fan via arc only (semi-ellipse covers whole)
  // build triangles fan from base left corner through arc
  // vertices: 0 = (xs + r, y0) rotate arc from th=0..pi; fan center = (xs, y0) included at index 0
  for (let i = 0; i < N; i++) {
    const a = 1 + i, b = 2 + i;
    if (facing > 0) idx.push(0, a, b); else idx.push(0, b, a);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function vaultGeo(xs, r, h, y0, z0, z1, nU = 20, nV = 4) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= nU; i++) {
    const th = (i / nU) * Math.PI;
    const x = xs + Math.cos(th) * r, y = y0 + Math.sin(th) * h;
    for (let j = 0; j <= nV; j++) {
      const z = z0 + ((z1 - z0) * j) / nV;
      pos.push(x, y, z);
      uv.push((th * r) / 8, z / 8);
    }
  }
  const row = nV + 1;
  for (let i = 0; i < nU; i++) {
    for (let j = 0; j < nV; j++) {
      const a = i * row + j, b = (i + 1) * row + j, c = (i + 1) * row + j + 1, d = i * row + j + 1;
      idx.push(a, b, d, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildNatatorium(b) {
  const g = mkGroup(b, 'natatorium');
  const outer = localRing(b.frame, b.parts[0].o);
  const info = bboxOf(outer);
  addMesh(g, wallGeo(offsetRing(outer, 0.7), 0, 1.0, { uPerMeter: 1 / 6 }), M.stone);
  const fGlass = getCurtain('glass');
  addStyle(g, [{ o: outer }], 0.0, 11.0, 'modern');
  // white piers
  const closed = outer.concat([outer[0]]);
  const piers = [];
  samplePolyline(closed, 8.4, (x, z, tx, tz, dist) => {
    const [nx, nz] = ringNormalOut(outer, tx, tz);
    piers.push(boxGeo(0.85, 11.6, 0.85, x + nx * 0.25, 5.9, z + nz * 0.25, Math.atan2(nx, nz)));
  });
  addMesh(g, mergeGeos(piers), M.whiteBright);
  addMesh(g, wallGeo(offsetRing(outer, 0.45), 11.0, 12.1, { uPerMeter: 1 / 8 }), M.whiteBright);

  // three barrel vaults
  const z0 = -48.0, z1 = 45.2, y0 = 11.6, r = 16.35, h = 10.2;
  const spans = [-33.0, 0.0, 33.0];
  const vaults = [];
  const caps = [];
  for (const xs of spans) {
    vaults.push(vaultGeo(xs, r, h, y0, z0, z1));
    caps.push(vaultCapGeo(xs, z1 + 0.02, r - 0.05, h - 0.05, y0, 1));
    caps.push(vaultCapGeo(xs, z0 - 0.02, r - 0.05, h - 0.05, y0, -1));
  }
  addMesh(g, mergeGeos(vaults), natatoriumMat);
  addMesh(g, mergeGeos(caps), fGlass.mat, { cast: false });

  // valley gutters
  const gut = [];
  for (const x of [-49.55, -16.65, 16.65, 49.55]) gut.push(boxGeo(0.95, 0.85, z1 - z0 + 1.2, x, y0 + 0.1, (z0 + z1) / 2));
  addMesh(g, mergeGeos(gut), M.whiteBright);
  // arch ribs
  const ribs = [];
  for (const z of [-34, -11, 12, 35]) {
    for (const xs of spans) {
      const pts = [];
      for (let e = 0; e <= 14; e++) {
        const th = (e / 14) * Math.PI;
        pts.push(new THREE.Vector3(xs + Math.cos(th) * (r + 0.18), y0 + Math.sin(th) * (h + 0.18), z));
      }
      ribs.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.2, 6, false));
    }
  }
  addMesh(g, mergeGeos(ribs), M.silverDark);
  // end fascia arches
  const fascia = [];
  for (const z of [z1 + 0.1, z0 - 0.1]) {
    for (const xs of spans) {
      const pts = [];
      for (let e = 0; e <= 14; e++) {
        const th = (e / 14) * Math.PI;
        pts.push(new THREE.Vector3(xs + Math.cos(th) * (r + 0.12), y0 + Math.sin(th) * (h + 0.12), z));
      }
      fascia.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.42, 6, false));
    }
  }
  addMesh(g, mergeGeos(fascia), M.whiteBright);

  // entrance
  const ez = info.z1;
  addMesh(g, mergeGeos([
    boxGeo(26, 0.7, 7.0, 0, 10.4, ez + 3.8),
    boxGeo(26, 0.45, 7.0, 0, 0.22, ez + 3.8),
    boxGeo(26, 0.45, 2.4, 0, 0.62, ez + 6.4),
  ]), M.whiteBright);
  addMesh(g, mergeGeos([
    cylinderGeo(0.38, 0.5, 10.1, -9.5, 0.4, ez + 6.2, 12),
    cylinderGeo(0.38, 0.5, 10.1, 9.5, 0.4, ez + 6.2, 12),
  ]), M.whiteBright);
  panelAt(g, 22, 9.4, fGlass.mat, 0, 5.9, ez + 0.35, Math.PI, 16, 8);
  plaque(g, '未来游泳馆', 9.5, 2.0, 0, 10.55, ez + 7.34);

  return g;
}

// ===========================================================================
// Second basic teaching-lab building (水明楼)
// ===========================================================================
function buildLab2(b) {
  const g = mkGroup(b, 'lab2');
  const parts = localParts(b);
  const outer = parts[0].o;
  const info = bboxOf(outer);
  addMesh(g, wallsForParts(offsetParts(parts, 0.5), 0, 1.0, { uPerMeter: 1 / 6 }), M.stone);
  addStyle(g, parts, 0.0, 5.4, 'redbrick');
  addMesh(g, wallsForParts(offsetParts(parts, 0.32), 5.4, 6.2, { uPerMeter: 1 / 8 }), M.stoneLight);
  addStyle(g, parts, 6.2, 21.3, 'lab2');
  addMesh(g, wallsForParts(offsetParts(parts, 0.42), 21.3, 22.35, { uPerMeter: 1 / 8 }), M.whiteBright);
  addMesh(g, roofGeo(parts[0], 22.32), getRoofMat('flat'), { cast: false });

  // solar panel rows on both wings
  const panels = new Instancer(new THREE.BoxGeometry(9.0, 0.18, 3.6), M.solar);
  const spots = [];
  for (const zz of [-30, -20, -10, 8, 18, 28]) {
    for (const xx of [-76, -62, -48, 52, 66, 80]) spots.push([xx, zz]);
    for (const xx of [-20, 0, 20]) spots.push([xx, zz > 0 ? 34 : -34]);
  }
  for (const [xx, zz] of pickRoofSpots(parts, spots)) {
    panels.add(xx, 23.5, zz, 1, 1, 1, 0, null, 0.36, 0);
  }
  // supports for panels
  const supGeo = [];
  for (const it of panels.items) {
    supGeo.push(boxGeo(7.6, 1.0, 0.25, it.x, 22.85, it.z - 1.2));
    supGeo.push(boxGeo(0.25, 1.1, 3.0, it.x, 22.9, it.z));
  }
  addMesh(g, mergeGeos(supGeo), M.darkMetal);
  panels.build(g, { name: 'solar' });

  // roof equipment
  const eq = pickRoofSpots(parts, [[-88, 0], [88, 0], [-34, 4], [38, -4], [0, 0]]);
  if (eq.length) addMesh(g, mergeGeos(equipmentGeo(eq, 22.32, { w: 5.0, h: 2.5, d: 3.4, seed: 9 })), M.concreteDark);

  // yellow corner tower
  const { corner, centroid } = bestCorner(outer, p => p[0] * 0.8 + p[1] * 0.6);
  const tx = corner[0] * 0.8 + centroid[0] * 0.2;
  const tz = corner[1] * 0.8 + centroid[1] * 0.2;
  const fY = getCurtain('stairsYellow');
  const tw = cylinderWallGeo(3.9, 0.6, 24.6, { bayW: 3.4, floorH: 4.2, seg: 28 });
  tw.translate(tx, 0, tz);
  addMesh(g, tw, fY.mat);
  addMesh(g, mergeGeos([
    cylinderGeo(4.25, 4.25, 0.6, tx, 6.2, tz, 26),
    cylinderGeo(4.25, 4.25, 0.6, tx, 14.6, tz, 26),
    cylinderGeo(4.25, 4.25, 0.6, tx, 22.6, tz, 26),
    cylinderGeo(4.45, 4.45, 0.75, tx, 24.6, tz, 26),
  ]), M.whiteBright);
  const cap = new THREE.SphereGeometry(3.9, 22, 8, 0, TAU, 0, Math.PI / 2);
  cap.scale(1, 0.36, 1);
  cap.translate(tx, 25.35, tz);
  addMesh(g, cap, M.silverSoft);

  // entrance canopy at front (+Z)
  const fz = info.z1;
  addMesh(g, mergeGeos([
    boxGeo(13, 0.5, 4.8, info.xm, 4.6, fz + 2.2),
    boxGeo(13, 0.42, 0.55, info.xm, 4.45, fz + 4.55),
    cylinderGeo(0.32, 0.4, 4.4, info.xm - 5.4, 0.2, fz + 4.1, 12),
    cylinderGeo(0.32, 0.4, 4.4, info.xm + 5.4, 0.2, fz + 4.1, 12),
  ]), M.whiteBright);
  plaque(g, '水明楼', 7.5, 1.8, info.xm, 5.25, fz + 4.86);

  return g;
}

// ===========================================================================
// Architecture & Environment college (筑景楼)
// ===========================================================================
function buildArch(b) {
  const g = mkGroup(b, 'arch');
  const parts = localParts(b);
  const outer = parts[0].o;
  const info = bboxOf(outer);
  addMesh(g, wallsForParts(offsetParts(parts, 0.4), 0, 2.2, { uPerMeter: 1 / 6 }), M.stoneDark);
  addStyle(g, parts, 0.0, 21.0, 'arch');
  addMesh(g, wallsForParts(offsetParts(parts, 0.38), 21.0, 22.3, { uPerMeter: 1 / 8 }), M.red);
  addMesh(g, roofGeo(parts[0], 22.2), getRoofMat('flat'), { cast: false });
  // cream cornice line
  addMesh(g, wallsForParts(offsetParts(parts, 0.2), 20.35, 21.05, { uPerMeter: 1 / 8 }), M.cream);
  // brick corner towers
  const brick = [];
  const { corner } = bestCorner(outer, p => p[0] + p[1]);
  const c2 = bestCorner(outer, p => -p[0] - p[1]).corner;
  brick.push(boxGeo(9.5, 23.0, 9.5, corner[0] * 0.85 + info.xm * 0.15, 11.5, corner[1] * 0.85 + info.zm * 0.15));
  brick.push(boxGeo(8.5, 22.6, 8.5, c2[0] * 0.85 + info.xm * 0.15, 11.3, c2[1] * 0.85 + info.zm * 0.15));
  addMesh(g, mergeGeos(brick), M.redBrick);
  // roof units
  const eq = pickRoofSpots(parts, [[-38, 0], [26, 0], [-10, 22], [18, 22], [-8, -22]]);
  if (eq.length) addMesh(g, mergeGeos(equipmentGeo(eq, 22.2, { w: 4.6, h: 2.4, d: 3.2, seed: 11 })), M.concreteDark);
  // entrance canopy
  const fz = info.z1;
  const cxE = info.xm;
  addMesh(g, mergeGeos([
    boxGeo(11, 0.5, 4.6, cxE, 5.4, fz + 2.0),
    cylinderGeo(0.35, 0.42, 5.2, cxE - 4.5, 0.25, fz + 3.8, 12),
    cylinderGeo(0.35, 0.42, 5.2, cxE + 4.5, 0.25, fz + 3.8, 12),
  ]), M.whiteBright);
  plaque(g, '筑景楼', 6.8, 1.7, cxE, 6.0, fz + 4.34);
  return g;
}

// ===========================================================================
// Complex building (易明楼)
// ===========================================================================
function buildComplex(b) {
  const g = mkGroup(b, 'complex');
  const parts = localParts(b);
  const outer = parts[0].o;
  const info = bboxOf(outer);
  addMesh(g, wallGeo(offsetRing(outer, 0.55), 0, 1.1, { uPerMeter: 1 / 6 }), M.stone);
  addStyle(g, parts, 0.0, 25.0, 'complex');
  addMesh(g, wallGeo(offsetRing(outer, 0.42), 25.0, 26.3, { uPerMeter: 1 / 8 }), M.cream);
  addMesh(g, roofGeo(parts[0], 26.28), getRoofMat('flat'), { cast: false });
  addMesh(g, wallGeo(offsetRing(outer, 0.16), 8.5, 9.05, { uPerMeter: 1 / 8 }), M.red);

  // yellow corner stair tower
  const { corner, centroid } = bestCorner(outer, p => p[0] + p[1] * 0.7);
  const tx = corner[0] * 0.78 + centroid[0] * 0.22, tz = corner[1] * 0.78 + centroid[1] * 0.22;
  const fY = getCurtain('stairsYellow');
  const tw = cylinderWallGeo(3.6, 0.6, 27.2, { bayW: 3.3, floorH: 4.2, seg: 26 });
  tw.translate(tx, 0, tz);
  addMesh(g, tw, fY.mat);
  addMesh(g, mergeGeos([
    cylinderGeo(3.95, 3.95, 0.55, tx, 9.0, tz, 24),
    cylinderGeo(3.95, 3.95, 0.55, tx, 18.0, tz, 24),
    cylinderGeo(4.15, 4.15, 0.7, tx, 27.2, tz, 24),
  ]), M.whiteBright);
  const cap = new THREE.SphereGeometry(3.6, 20, 8, 0, TAU, 0, Math.PI / 2);
  cap.scale(1, 0.34, 1); cap.translate(tx, 27.9, tz);
  addMesh(g, cap, M.silverSoft);

  // roof equipment
  const eq = pickRoofSpots(parts, [[info.xm, info.zm], [info.xm - 20, info.zm - 8], [info.xm + 18, info.zm + 8], [info.xm + 8, info.zm - 18]]);
  if (eq.length) addMesh(g, mergeGeos(equipmentGeo(eq, 26.28, { w: 5.0, h: 2.6, d: 3.4, seed: 13 })), M.concreteDark);

  // entrance canopy (choose +Z-most edge)
  const fz = info.z1;
  addMesh(g, mergeGeos([
    boxGeo(13, 0.5, 5.4, info.xm - 6, 5.6, fz + 2.2),
    cylinderGeo(0.36, 0.44, 5.4, info.xm - 11, 0.25, fz + 4.2, 12),
    cylinderGeo(0.36, 0.44, 5.4, info.xm - 1, 0.25, fz + 4.2, 12),
  ]), M.whiteBright);
  plaque(g, '易明楼', 6.8, 1.7, info.xm - 6, 6.2, fz + 4.94);
  return g;
}

// ===========================================================================
// Tennis training centre (瑞升网球训练中心)
// ===========================================================================
function buildTennis(b) {
  const g = mkGroup(b, 'tennis');
  const outer = localRing(b.frame, b.parts[0].o);
  const info = bboxOf(outer);
  addMesh(g, wallGeo(offsetRing(outer, 0.7), 0, 1.0, { uPerMeter: 1 / 6 }), M.stone);
  addStyle(g, [{ o: outer }], 0.0, 9.6, 'modern');
  addMesh(g, wallGeo(offsetRing(outer, 0.45), 9.6, 10.7, { uPerMeter: 1 / 8 }), M.whiteBright);
  addMesh(g, roofGeo({ o: offsetRing(outer, 0.3) }, 10.45), getRoofMat('flat'), { cast: false });
  // barrel vault running along local X
  const L = info.w - 2.0, r = info.d / 2 - 0.6, h = 5.2, y0 = 10.6;
  const vg = vaultGeo(0, r, h, y0, -L / 2, L / 2, 22, 4);
  vg.rotateY(Math.PI / 2);
  vg.translate(info.xm, 0, info.zm);
  addMesh(g, vg, natatoriumMat);
  const c1 = vaultCapGeo(0, L / 2 + 0.02, r - 0.05, h - 0.05, y0, 1);
  c1.rotateY(Math.PI / 2); c1.translate(info.xm, 0, info.zm);
  const c2 = vaultCapGeo(0, -L / 2 - 0.02, r - 0.05, h - 0.05, y0, -1);
  c2.rotateY(Math.PI / 2); c2.translate(info.xm, 0, info.zm);
  addMesh(g, mergeGeos([c1, c2]), getCurtain('glass').mat, { cast: false });
  const ribs = [];
  for (let k = -2; k <= 2; k++) {
    const zc = (k * L) / 5;
    const pts = [];
    for (let e = 0; e <= 14; e++) {
      const th = (e / 14) * Math.PI;
      pts.push(new THREE.Vector3(info.xm + zc, y0 + Math.sin(th) * (h + 0.15), info.zm + Math.cos(th) * (r + 0.15)));
    }
    ribs.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.22, 6, false));
  }
  addMesh(g, mergeGeos(ribs), M.silverDark);
  const ez = info.z1;
  addMesh(g, mergeGeos([
    boxGeo(16, 0.6, 6.4, info.xm, 7.6, ez + 3.0),
    cylinderGeo(0.36, 0.44, 7.5, info.xm - 6, 0.25, ez + 5.4, 12),
    cylinderGeo(0.36, 0.44, 7.5, info.xm + 6, 0.25, ez + 5.4, 12),
  ]), M.whiteBright);
  plaque(g, '瑞升网球训练中心', 10.5, 2.0, info.xm, 7.65, ez + 6.24);
  return g;
}

// ===========================================================================
// Multidisciplinary Innovation Building (多学科交叉研究创新大楼 · 网安 / 空天)
// ===========================================================================
function buildGjc(b) {
  const g = mkGroup(b, 'gjc');
  const parts = localParts(b);
  const glassMat = getCurtain('glass').mat;
  const terra = bandMat('#b4664e');
  const finRed = bandMat('#a8372c');
  const cream = bandMat('#efe5d3');
  const creamLight = bandMat('#f5efe2');
  const railMat = new THREE.MeshStandardMaterial({
    color: '#b9cfdb', roughness: 0.18, metalness: 0.25, transparent: true, opacity: 0.5, envMapIntensity: 1.15,
  });

  const HX = 30.6, HZ = 17.8;
  const G1 = 5.6, B1 = G1 + 1.0, CTOP = 13.4, PTOP = CTOP + 0.75;
  const TX = 26.6, TZ0 = -12.6, TZ1 = 15.2;
  const FLOOR = 3.55, NF = 6;
  const TTOP = PTOP + NF * FLOOR;
  const TB = TTOP + 0.85;
  const WX = 23.6, WZ0 = -10.4, WZ1 = 12.8;
  const WTOP = TB + 3.3;

  // plinth & entrance steps
  addMesh(g, mergeGeos([
    boxGeo(HX * 2 + 1.8, 0.5, HZ * 2 + 1.8, 0, 0.25, 0),
    boxGeo(28, 0.34, 1.6, 0, 0.17, HZ + 0.9 + 0.7),
    boxGeo(30, 0.17, 1.2, 0, 0.085, HZ + 0.9 + 1.4 + 0.5),
  ]), M.stone);

  // ground storey: recessed glazing behind deep pilotis
  addMesh(g, boxGeo(58.4, G1, 31.6, 0, G1 / 2, -0.4), M.concreteDark, { cast: false });
  panelAt(g, 58.0, G1, glassMat, 0, G1 / 2, 15.9, 0, 16, 8);
  panelAt(g, 31.6, G1, glassMat, HX - 0.55, G1 / 2, 0, Math.PI / 2, 16, 8);
  panelAt(g, 31.6, G1, glassMat, -HX + 0.55, G1 / 2, 0, -Math.PI / 2, 16, 8);
  const cols = [];
  for (let k = -5; k <= 5; k++) cols.push(boxGeo(1.3, G1, 1.3, k * 5.5, G1 / 2, HZ - 0.95));
  for (const sx of [-1, 1]) {
    cols.push(boxGeo(1.3, G1, 1.3, sx * (HX - 0.95), G1 / 2, HZ - 0.95));
    for (const z of [-11.5, -4.5, 2.5, 9.5]) cols.push(boxGeo(1.2, G1, 1.2, sx * (HX - 0.8), G1 / 2, z));
  }
  addMesh(g, mergeGeos(cols), cream);
  // red display boards under the colonnade
  addMesh(g, mergeGeos([
    boxGeo(2.0, 3.7, 0.16, -5.5, 2.25, 16.0),
    boxGeo(2.0, 3.7, 0.16, 5.5, 2.25, 16.0),
  ]), finRed, { cast: false });

  // transition band over the pilotis
  addMesh(g, boxGeo(HX * 2 + 1.2, 1.0, HZ * 2 + 1.2, 0, G1 + 0.5, 0), creamLight);

  // cream podium block (floors 2-3) with punched windows
  addMesh(g, boxGeo(HX * 2 - 1.6, CTOP - B1, HZ * 2 - 1.6, 0, (B1 + CTOP) / 2, 0), cream);
  const wins = [], sills = [];
  for (const wy of [8.3, 11.55]) {
    for (let k = -6; k <= 6; k++) {
      wins.push(boxGeo(2.5, 2.15, 0.14, k * 4.45, wy, 17.02));
      sills.push(boxGeo(2.95, 0.18, 0.3, k * 4.45, wy - 1.28, 17.1));
    }
    for (let k = -3; k <= 3; k++) {
      wins.push(boxGeo(0.14, 2.15, 2.5, 29.82, wy, k * 4.45));
      wins.push(boxGeo(0.14, 2.15, 2.5, -29.82, wy, k * 4.45));
    }
    for (let k = -4; k <= 4; k++) wins.push(boxGeo(2.5, 2.15, 0.14, k * 6.2, wy, -17.02));
  }
  addMesh(g, mergeGeos(wins), darkGlassMat, { cast: false });
  addMesh(g, mergeGeos(sills), M.whiteBright);
  // podium cornice / parapet
  addMesh(g, boxGeo(HX * 2 + 0.5, 0.75, HZ * 2 + 0.5, 0, CTOP + 0.375, 0), creamLight);

  // terracotta tower (floors 4-9)
  const tH = TTOP - PTOP, tMid = (PTOP + TTOP) / 2, tCz = (TZ0 + TZ1) / 2, tD = TZ1 - TZ0;
  addMesh(g, boxGeo(TX * 2, tH, tD, 0, tMid, tCz), terra);
  for (let k = 0; k < NF; k++) {
    const gy = PTOP + k * FLOOR + 1.0, gh = 2.05;
    panelAt(g, TX * 2 - 0.5, gh, glassMat, 0, gy + gh / 2, TZ1 + 0.07, 0, 16, 8);
    panelAt(g, TX * 2 - 0.5, gh, glassMat, 0, gy + gh / 2, TZ0 - 0.07, Math.PI, 16, 8);
    panelAt(g, tD - 0.5, gh, glassMat, TX + 0.07, gy + gh / 2, tCz, Math.PI / 2, 16, 8);
    panelAt(g, tD - 0.5, gh, glassMat, -TX - 0.07, gy + gh / 2, tCz, -Math.PI / 2, 16, 8);
  }
  // projecting balcony slabs, glass railings + handrails
  const slabs = [], rails = [];
  for (let k = 1; k <= NF; k++) {
    const sy = PTOP + k * FLOOR;
    slabs.push(boxGeo(TX * 2 + 1.0, 0.26, 1.45, 0, sy - 0.13, TZ1 + 0.62));
    if (k < NF) {
      rails.push(boxGeo(TX * 2 + 0.9, 0.98, 0.07, 0, sy + 0.5, TZ1 + 1.3));
      slabs.push(boxGeo(TX * 2 + 0.95, 0.1, 0.16, 0, sy + 1.03, TZ1 + 1.3));
    }
  }
  addMesh(g, mergeGeos(slabs), creamLight);
  addMesh(g, mergeGeos(rails), railMat, { cast: false, receive: false });

  // vertical red fins
  const fins = [];
  for (let k = 0; k < 12; k++) fins.push(boxGeo(0.5, tH, 0.8, -24.2 + k * 4.4, tMid, TZ1 + 0.34));
  for (const sx of [-1, 1]) {
    fins.push(boxGeo(1.9, tH, 0.95, sx * (TX - 0.95), tMid, TZ1 + 0.38));
    fins.push(boxGeo(0.9, tH, 1.9, sx * (TX + 0.38), tMid, TZ1 - 0.95));
    fins.push(boxGeo(0.9, tH, 1.9, sx * (TX + 0.38), tMid, TZ0 + 0.95));
    for (let k = 0; k < 6; k++) fins.push(boxGeo(0.8, tH, 0.5, sx * (TX + 0.34), tMid, -8.0 + k * 3.9));
  }
  for (let k = 0; k < 10; k++) fins.push(boxGeo(0.5, tH, 0.65, -22.05 + k * 4.9, tMid, TZ0 - 0.28));
  addMesh(g, mergeGeos(fins), finRed);

  // top band above terracotta
  addMesh(g, boxGeo(TX * 2 + 1.6, 0.85, tD + 1.6, 0, TTOP + 0.425, tCz), creamLight);

  // white setback top floor
  const wD = WZ1 - WZ0, wCz = (WZ0 + WZ1) / 2;
  addMesh(g, boxGeo(WX * 2, 3.3, wD, 0, TB + 1.65, wCz), M.white);
  addMesh(g, mergeGeos([
    boxGeo(40.0, 1.35, 0.14, 0, TB + 2.0, WZ1 + 0.05),
    boxGeo(40.0, 1.35, 0.14, 0, TB + 2.0, WZ0 - 0.05),
    boxGeo(0.14, 1.35, 17.0, WX + 0.05, TB + 2.0, 1.0),
    boxGeo(0.14, 1.35, 17.0, -WX - 0.05, TB + 2.0, 1.0),
  ]), darkGlassMat, { cast: false });
  const mull = [];
  for (let k = -6; k <= 6; k++) mull.push(boxGeo(0.18, 1.4, 0.22, k * 3.1, TB + 2.0, WZ1 + 0.1));
  mull.push(
    boxGeo(WX * 2 + 0.5, 0.5, 0.4, 0, WTOP + 0.1, WZ1 + 0.05),
    boxGeo(WX * 2 + 0.5, 0.5, 0.4, 0, WTOP + 0.1, WZ0 - 0.05),
    boxGeo(0.4, 0.5, wD + 0.5, WX + 0.05, WTOP + 0.1, wCz),
    boxGeo(0.4, 0.5, wD + 0.5, -WX - 0.05, WTOP + 0.1, wCz),
  );
  addMesh(g, mergeGeos(mull), M.whiteBright);

  // slanted glass atrium (trapezoid prism + glazing + mullions)
  const AX0 = -15.5, AX1 = 11.5, AZ0 = 4.2, AZ1 = 15.7, AY0 = TB, AY1 = 41.9, AYb = 39.9;
  const shape = new THREE.Shape();
  shape.moveTo(-AZ0, AY0);
  shape.lineTo(-AZ1, AY0);
  shape.lineTo(-AZ1, AY1);
  shape.lineTo(-AZ0, AYb);
  shape.closePath();
  const prism = new THREE.ExtrudeGeometry(shape, { depth: AX1 - AX0, bevelEnabled: false });
  prism.rotateY(Math.PI / 2);
  prism.translate(AX0, 0, 0);
  addMesh(g, prism, M.white);
  panelAt(g, AX1 - AX0 - 0.3, AY1 - AY0 - 0.05, glassMat, (AX0 + AX1) / 2, (AY0 + AY1) / 2, AZ1 + 0.08, 0, 16, 8);
  const run = AZ1 - AZ0, rise = AY1 - AYb;
  const slLen = Math.hypot(run, rise), th = Math.atan2(rise, run);
  const sg = new THREE.PlaneGeometry(AX1 - AX0 - 0.3, slLen);
  {
    const uv = sg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ((AX1 - AX0 - 0.3) / 16), uv.getY(i) * (slLen / 8));
    uv.needsUpdate = true;
  }
  sg.rotateX(-Math.PI / 2);
  sg.rotateX(-th);
  sg.translate((AX0 + AX1) / 2, (AY1 + AYb) / 2 + 0.07, (AZ1 + AZ0) / 2);
  const slopeMesh = new THREE.Mesh(sg, glassMat);
  slopeMesh.receiveShadow = true;
  g.add(slopeMesh);
  const bars = [];
  for (let k = 0; k <= 6; k++) {
    const bx = AX0 + 0.35 + k * ((AX1 - AX0 - 0.7) / 6);
    const bar = new THREE.BoxGeometry(0.22, 0.16, slLen + 0.2);
    bar.rotateX(-th);
    bar.translate(bx, (AY1 + AYb) / 2 + 0.12, (AZ1 + AZ0) / 2);
    bars.push(bar);
    bars.push(boxGeo(0.22, AY1 - AY0 - 0.1, 0.22, bx, (AY0 + AY1) / 2, AZ1 + 0.14));
  }
  bars.push(boxGeo(AX1 - AX0 + 0.3, 0.22, 0.25, (AX0 + AX1) / 2, AY1 + 0.02, AZ1 + 0.12));
  addMesh(g, mergeGeos(bars), M.whiteBright);

  // penthouse + roof equipment
  addMesh(g, mergeGeos([
    boxGeo(11, 2.5, 6.2, 8.0, WTOP + 1.25, -4.6),
    boxGeo(11.4, 0.55, 6.6, 8.0, WTOP + 2.2, -4.6),
  ]), M.white);
  const eq = pickRoofSpots(parts, [[-14, -5], [-4, -6], [17, 1]]);
  if (eq.length) addMesh(g, mergeGeos(equipmentGeo(eq, WTOP, { w: 4.2, h: 2.2, d: 3.0, seed: 19 })), M.concreteDark);

  // plaque on the pilotis fascia
  plaque(g, '多学科交叉研究创新大楼', 14.0, 0.92, 0, G1 + 0.5, HZ + 0.66, 0);
  return g;
}

// ===========================================================================
// Public entry
// ===========================================================================
export const CUSTOM_STYLES = new Set(['library', 'teach1', 'laboratory', 'admin', 'gym', 'natatorium', 'lab2', 'arch', 'complex', 'tennis', 'gjc']);

export function buildCustom(b) {
  switch (b.style) {
    case 'library': return buildLibrary(b);
    case 'admin': return buildAdmin(b);
    case 'teach1': return buildTeach1(b);
    case 'laboratory': return buildLaboratory(b);
    case 'gym': return buildGym(b);
    case 'natatorium': return buildNatatorium(b);
    case 'lab2': return buildLab2(b);
    case 'arch': return buildArch(b);
    case 'complex': return buildComplex(b);
    case 'tennis': return buildTennis(b);
    case 'gjc': return buildGjc(b);
    default: return null;
  }
}
