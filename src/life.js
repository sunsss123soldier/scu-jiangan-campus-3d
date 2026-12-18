import * as THREE from 'three';
import { boxGeo } from './arch.js';
import { mergeGeos } from './utils.js';

const TAU = Math.PI * 2;

function compileRoute(pts, closed = false) {
  const P = [];
  const Y = [];
  for (const p of pts) {
    if (p[1] === undefined) continue;
    P.push(new THREE.Vector2(p[0], p[1]));
    Y.push(p[2] || 0);
  }
  const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + P[i].distanceTo(P[i - 1]));
  if (closed) cum.push(cum[cum.length - 1] + P[0].distanceTo(P[P.length - 1]));
  return { P, Y, cum, len: cum[cum.length - 1], closed };
}

function routePoint(rt, s, out) {
  const L = rt.len;
  s = ((s % L) + L) % L;
  let lo = 0, hi = rt.cum.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (rt.cum[mid] <= s) lo = mid; else hi = mid; }
  const a = rt.P[lo], b = rt.P[(lo + 1) % rt.P.length];
  const seg = rt.cum[lo + 1] - rt.cum[lo] || 1;
  const t = (s - rt.cum[lo]) / seg;
  const ya = rt.Y[lo] || 0, yb = rt.Y[(lo + 1) % rt.Y.length] || 0;
  out.x = a.x + (b.x - a.x) * t;
  out.z = a.y + (b.y - a.y) * t;
  out.y = ya + (yb - ya) * t;
  out.tx = (b.x - a.x) / seg;
  out.tz = (b.y - a.y) / seg;
  return out;
}

function circlePts(cx, cz, r, n = 14) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
  }
  return pts;
}

const PED_COLORS = [
  '#2f4b6e', '#b8553f', '#e6dfd0', '#3c6e5a', '#d9a441', '#7a4d7a', '#40474e',
  '#c96b4a', '#89a3b8', '#f0e7d2', '#4a5d8a', '#a63d2b', '#556b2f', '#d8cfc0', '#8a3f52',
];

export function buildLife(scene, data, opts = {}) {
  void opts;
  const group = new THREE.Group();
  group.name = 'life';
  scene.add(group);

  let seed = 20261218;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const lerp = (a, b, t) => a + (b - a) * t;
  const pick = (arr) => arr[Math.floor(rand() * arr.length) % arr.length];

  const roadById = new Map((data.roads || []).map((r) => [r.id, r]));
  const roadPts = (id) => {
    const r = roadById.get(id);
    return r && r.path && r.path.length >= 2 ? r.path : null;
  };
  const pitchByName = (part) => (data.pitches || []).find((p) => (p.name || '').includes(part));

  // -------------------------------------------------------------------------
  // agents: pedestrians
  // -------------------------------------------------------------------------
  const pedDefs = [];
  function addPeds(rt, n, o = {}) {
    const speed = o.speed || [1.05, 1.6];
    const lane = o.lane != null ? o.lane : 2.4;
    const ping = !rt.closed && o.ping !== false;
    for (let i = 0; i < n; i++) {
      pedDefs.push({
        rt, ping,
        s0: rand() * rt.len,
        dir: rand() < 0.5 ? 1 : -1,
        speed: lerp(speed[0], speed[1], rand()),
        off: (rand() * 2 - 1) * lane,
        sc: 0.92 + rand() * 0.16,
        col: new THREE.Color(pick(PED_COLORS)),
        ph: rand() * TAU,
      });
    }
  }
  function addRoadPeds(id, n, o) {
    const p = roadPts(id);
    if (!p) return;
    addPeds(compileRoute(p, false), n, o);
  }
  function addLoopPeds(cx, cz, r, n, o = {}) {
    addPeds(compileRoute(circlePts(cx, cz, r), true), n, { lane: 0.8, ping: false, ...o });
  }

  // lakeside / library promenade
  addRoadPeds('w604437740', 18, { lane: 1.4, speed: [0.9, 1.45] });
  addRoadPeds('w1490040518', 8, { lane: 1.2 });
  addRoadPeds('w1490040519', 5, { lane: 1.0 });
  addRoadPeds('w604460252', 14, { lane: 2.6 });
  addRoadPeds('w604460251', 12, { lane: 2.4 });
  addRoadPeds('w604464547', 8, { lane: 2.4 });
  // west life zone / qingchun plaza streets
  addRoadPeds('w484351214', 10, { lane: 1.8 });
  addRoadPeds('w484351220', 10, { lane: 1.8 });
  addRoadPeds('w484351225', 8, { lane: 1.6 });
  addRoadPeds('w859542692', 22, { lane: 2.8 });
  addRoadPeds('w859542693', 6, { lane: 1.4 });
  addRoadPeds('w599567591', 12, { lane: 2.4 });
  addRoadPeds('w604460250', 8, { lane: 2.4 });
  // east / teaching zone
  addRoadPeds('w484339158', 14, { lane: 2.6 });
  addRoadPeds('w484339160', 14, { lane: 2.6 });
  addRoadPeds('w484339161', 10, { lane: 2.4 });
  addRoadPeds('w484339163', 8, { lane: 2.4 });
  addRoadPeds('w484339152', 10, { lane: 2.4 });
  addRoadPeds('w573626553', 6, { lane: 2.2 });
  addRoadPeds('w956998271', 8, { lane: 2.4 });
  addRoadPeds('w484339151', 6, { lane: 2.2 });
  // plazas: people strolling in loose rings
  addLoopPeds(-485, 314, 9, 5, { speed: [0.7, 1.1] });
  addLoopPeds(-485, 314, 18, 5, { speed: [0.8, 1.2] });
  addLoopPeds(-485, 314, 27, 4, { speed: [0.8, 1.25] });
  addLoopPeds(72, 97, 6.5, 3, { speed: [0.6, 0.95] });
  addLoopPeds(72, 97, 12, 4, { speed: [0.7, 1.05] });
  addLoopPeds(211, 362, 11, 5, { speed: [0.75, 1.1] });
  // long bridge: strollers on both decks
  const lb = data.longBridge;
  if (lb && lb.decks) {
    lb.decks.forEach((dk) => {
      if (dk.pts && dk.pts.length >= 2) addPeds(compileRoute(dk.pts.map((p) => [p[0], p[1], 0.21]), false), 10, { lane: 1.6, speed: [0.85, 1.35] });
    });
  }

  // flashmob (qingchun plaza event, shown only when triggered)
  const FLASH_N = 12;
  const flashDefs = [];
  for (let i = 0; i < FLASH_N; i++) {
    flashDefs.push({
      a: (i / FLASH_N) * TAU,
      col: new THREE.Color(pick(['#c1503a', '#2f4b6e', '#d9a441', '#3c6e5a', '#e6dfd0'])),
      sc: 0.95 + rand() * 0.1,
      ph: rand() * TAU,
    });
  }

  // -------------------------------------------------------------------------
  // agent meshes (instanced)
  // -------------------------------------------------------------------------
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88 });
  const skinMat = new THREE.MeshStandardMaterial({ color: '#e3c2a0', roughness: 0.8 });
  const legMat = new THREE.MeshStandardMaterial({ color: '#3b4048', roughness: 0.9 });

  const pedBodyGeo = (() => {
    const torso = new THREE.CapsuleGeometry(0.19, 0.56, 3, 8);
    torso.translate(0, 0.88, 0);
    return torso;
  })();
  const pedHeadGeo = (() => { const g = new THREE.SphereGeometry(0.135, 8, 6); g.translate(0, 1.5, 0); return g; })();
  const pedLegGeo = (() => mergeGeos([
    boxGeo(0.13, 0.46, 0.16, -0.1, 0.23, 0),
    boxGeo(0.13, 0.46, 0.16, 0.1, 0.23, 0),
  ]))();

  const NP = pedDefs.length + flashDefs.length;
  const pedBody = new THREE.InstancedMesh(pedBodyGeo, bodyMat, NP);
  const pedHead = new THREE.InstancedMesh(pedHeadGeo, skinMat, NP);
  const pedLegs = new THREE.InstancedMesh(pedLegGeo, legMat, NP);
  for (const m of [pedBody, pedHead, pedLegs]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    group.add(m);
  }
  pedDefs.forEach((d, i) => pedBody.setColorAt(i, d.col));
  flashDefs.forEach((d, i) => pedBody.setColorAt(pedDefs.length + i, d.col));
  if (pedBody.instanceColor) pedBody.instanceColor.needsUpdate = true;

  // -------------------------------------------------------------------------
  // cyclists
  // -------------------------------------------------------------------------
  const cycDefs = [];
  function addCyclists(id, n, o = {}) {
    const p = roadPts(id);
    if (!p) return;
    const rt = compileRoute(p, false);
    const speed = o.speed || [4.2, 5.8];
    for (let i = 0; i < n; i++) {
      cycDefs.push({
        rt, s0: rand() * rt.len, speed: lerp(speed[0], speed[1], rand()),
        off: (o.lane != null ? o.lane : 2.2) * (rand() < 0.5 ? -1 : 1) * (0.35 + rand() * 0.65),
        sc: 0.95 + rand() * 0.1, col: new THREE.Color(pick(['#31506e', '#a63d2b', '#3c6e5a', '#d9a441', '#444c56', '#7a4d7a'])),
        ph: rand() * TAU,
      });
    }
  }
  addCyclists('w484339158', 6);
  addCyclists('w484339160', 6);
  addCyclists('w484339161', 5);
  addCyclists('w859542692', 7);
  addCyclists('w599567591', 4);
  addCyclists('w604460252', 5);
  addCyclists('w484339152', 5);
  addCyclists('w573626553', 3);
  addCyclists('w956998271', 3);

  const cycGeo = (() => {
    const geos = [];
    const w1 = new THREE.TorusGeometry(0.33, 0.045, 6, 14); w1.rotateY(Math.PI / 2); w1.translate(0, 0.34, 0.56); geos.push(w1);
    const w2 = new THREE.TorusGeometry(0.33, 0.045, 6, 14); w2.rotateY(Math.PI / 2); w2.translate(0, 0.34, -0.56); geos.push(w2);
    geos.push(boxGeo(0.08, 0.12, 1.2, 0, 0.68, 0));                 // frame
    geos.push(boxGeo(0.5, 0.06, 0.08, 0, 1.02, 0.45));              // handlebar
    geos.push(boxGeo(0.14, 0.42, 0.14, 0, 0.5, -0.5));              // seat post
    const rider = new THREE.CapsuleGeometry(0.17, 0.5, 3, 8);
    rider.rotateX(-0.38); rider.translate(0, 1.16, -0.02); geos.push(rider);
    const head = new THREE.SphereGeometry(0.13, 8, 6); head.translate(0, 1.62, 0.14); geos.push(head);
    return mergeGeos(geos);
  })();
  const cycMesh = new THREE.InstancedMesh(cycGeo, bodyMat.clone(), Math.max(1, cycDefs.length));
  cycMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  cycMesh.frustumCulled = false;
  cycDefs.forEach((d, i) => cycMesh.setColorAt(i, d.col));
  if (cycMesh.instanceColor) cycMesh.instanceColor.needsUpdate = true;
  group.add(cycMesh);

  // -------------------------------------------------------------------------
  // joggers on the two stadium tracks
  // -------------------------------------------------------------------------
  const trackDefs = [];
  const stadiums = [];
  const st1 = pitchByName('第一运动场');
  const st2 = pitchByName('二号运动场');
  for (const st of [st1, st2]) {
    if (!st || !st.frame) continue;
    const frame = { cx: st.frame.cx, cz: st.frame.cz, rot: st.frame.rot };
    const info = { frame, half: 37, Ls: 74, runners: [] };
    const n = st === st1 ? 6 : 5;
    for (let i = 0; i < n; i++) {
      const lane = i % 4;
      const R = 42 - 1.22 * (lane + 0.5);
      const Lc = Math.PI * R;
      const L = 2 * info.Ls + 2 * Lc;
      const def = {
        frame, half: info.half, R, Ls: info.Ls, Lc, L,
        s0: rand() * L, speed: lerp(2.7, 3.6, rand()),
        col: new THREE.Color(pick(['#c1503a', '#2f4b6e', '#e6dfd0', '#d9a441', '#3c6e5a', '#40474e'])),
        sc: 0.95 + rand() * 0.1, ph: rand() * TAU,
      };
      info.runners.push(def);
      trackDefs.push(def);
    }
    stadiums.push(info);
  }
  const runBody = new THREE.InstancedMesh(pedBodyGeo, bodyMat.clone(), Math.max(1, trackDefs.length));
  const runHead = new THREE.InstancedMesh(pedHeadGeo, skinMat, Math.max(1, trackDefs.length));
  const runLegs = new THREE.InstancedMesh(pedLegGeo, legMat, Math.max(1, trackDefs.length));
  for (const m of [runBody, runHead, runLegs]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    group.add(m);
  }
  trackDefs.forEach((d, i) => runBody.setColorAt(i, d.col));
  if (runBody.instanceColor) runBody.instanceColor.needsUpdate = true;

  function stadiumPoint(d, s, out) {
    const { half, R, Ls, Lc, L } = d;
    s = ((s % L) + L) % L;
    let lx, lz, hx, hz;
    if (s < Ls) { lx = -half + s; lz = -R; hx = 1; hz = 0; }
    else if (s < Ls + Lc) {
      const th = -Math.PI / 2 + ((s - Ls) / Lc) * Math.PI;
      lx = half + Math.cos(th) * R; lz = Math.sin(th) * R;
      hx = -Math.sin(th); hz = Math.cos(th);
    } else if (s < 2 * Ls + Lc) {
      const u = s - Ls - Lc;
      lx = half - u; lz = R; hx = -1; hz = 0;
    } else {
      const th = Math.PI / 2 + ((s - 2 * Ls - Lc) / Lc) * Math.PI;
      lx = -half + Math.cos(th) * R; lz = Math.sin(th) * R;
      hx = Math.sin(th); hz = -Math.cos(th);
    }
    const c = Math.cos(d.frame.rot), sn = Math.sin(d.frame.rot);
    out.x = d.frame.cx + lx * c - lz * sn;
    out.z = d.frame.cz + lx * sn + lz * c;
    out.tx = hx * c - hz * sn;
    out.tz = hx * sn + hz * c;
    return out;
  }

  // -------------------------------------------------------------------------
  // shuttle buses on the ring road
  // -------------------------------------------------------------------------
  const busPts = [];
  {
    const pushRoad = (id, o = {}) => {
      const r = roadById.get(id);
      if (!r || !r.path || r.path.length < 2) return;
      let arr = o.pts || r.path.map((p) => [p[0], p[1], 0.12]);
      if (o.rev) arr = arr.slice().reverse();
      if (o.skip && busPts.length) arr = arr.slice(1);
      if (r.bridge && arr.length === 2) {
        // short arched bridge segments: subdivide so the bus climbs over the hump
        const w = r.width || 10;
        const h = w >= 24 ? 3.2 : w >= 14 ? 2.4 : w >= 8 ? 1.9 : 1.2;
        const A = arr[0], B = arr[1];
        const segLen = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
        const sub = Math.max(5, Math.round(segLen / 8));
        const tall = [];
        for (let k = 0; k <= sub; k++) {
          const t = k / sub;
          tall.push([
            lerp(A[0], B[0], t), lerp(A[1], B[1], t),
            0.12 + h * Math.pow(Math.sin(Math.PI * t), 0.55),
          ]);
        }
        arr = tall;
      }
      for (const p of arr) busPts.push(p);
    };
    pushRoad('w487495695', { rev: true });
    pushRoad('w487495696', { rev: true, skip: true });
    pushRoad('w337931382', { rev: true, skip: true });
    pushRoad('w487495731', { rev: true, skip: true });
    pushRoad('w681334497', { rev: true, skip: true });
    pushRoad('w681334498', { rev: true, skip: true });
    pushRoad('w487495732', { rev: true, skip: true });
    const p2 = roadPts('w219872348');
    if (p2) pushRoad('w219872348', { pts: p2.slice(3).map((p) => [p[0], p[1], 0.12]), skip: true });
    pushRoad('w487495706', { skip: true });
    const p5 = roadPts('w487495705');
    if (p5) pushRoad('w487495705', { pts: p5.slice(1, 3).map((p) => [p[0], p[1], 0.12]) });
  }
  const busRoute = busPts.length > 3 ? compileRoute(busPts, true) : null;

  const busWinMat = new THREE.MeshStandardMaterial({ color: '#1f3340', roughness: 0.2, metalness: 0.4, emissive: '#ffd98f', emissiveIntensity: 0.12 });
  const busGreenMat = new THREE.MeshStandardMaterial({ color: '#2f7a57', roughness: 0.5 });
  const busWhiteMat = new THREE.MeshStandardMaterial({ color: '#f2efe6', roughness: 0.5 });
  const busDarkMat = new THREE.MeshStandardMaterial({ color: '#23262a', roughness: 0.7 });
  const busLightMat = new THREE.MeshStandardMaterial({ color: '#fff4cf', emissive: '#ffe6a8', emissiveIntensity: 0.4, roughness: 0.4 });

  function makeBus() {
    const b = new THREE.Group();
    const add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.matrixAutoUpdate = false; m.castShadow = true; b.add(m); return m; };
    add(boxGeo(2.5, 2.45, 8.6, 0, 1.95, 0), busWhiteMat);
    add(boxGeo(2.56, 0.36, 8.3, 0, 1.12, 0), busGreenMat);
    add(mergeGeos([
      boxGeo(2.54, 0.85, 6.9, 0, 2.48, -0.35),
      boxGeo(2.1, 0.95, 0.12, 0, 2.35, 4.31),
    ]), busWinMat);
    add(mergeGeos([
      boxGeo(1.7, 0.26, 2.6, 0, 3.3, -0.6),
      boxGeo(2.46, 0.2, 8.4, 0, 0.78, 0),
    ]), busWhiteMat);
    const wheels = [];
    for (const z of [2.75, -2.75]) for (const x of [-1.18, 1.18]) {
      const wg = new THREE.CylinderGeometry(0.46, 0.46, 0.3, 12);
      wg.rotateZ(Math.PI / 2); wg.translate(x, 0.46, z); wheels.push(wg);
    }
    add(mergeGeos(wheels), busDarkMat);
    add(mergeGeos([
      boxGeo(0.34, 0.2, 0.08, -0.8, 1.05, 4.32),
      boxGeo(0.34, 0.2, 0.08, 0.8, 1.05, 4.32),
    ]), busLightMat);
    return b;
  }
  const buses = [];
  if (busRoute) {
    for (let i = 0; i < 2; i++) {
      const b = makeBus();
      group.add(b);
      buses.push({ g: b, s: (i / 2) * busRoute.len, speed: 10.6 + i * 0.6 });
    }
  }

  // -------------------------------------------------------------------------
  // waterfowl on the lake
  // -------------------------------------------------------------------------
  const swanMat = new THREE.MeshStandardMaterial({ color: '#f5f3ec', roughness: 0.75 });
  const duckMat = new THREE.MeshStandardMaterial({ color: '#7d6b55', roughness: 0.85 });
  const duckHeadMat = new THREE.MeshStandardMaterial({ color: '#2c5a42', roughness: 0.7 });
  const beakMat = new THREE.MeshStandardMaterial({ color: '#dd8b2c', roughness: 0.6 });
  const waterfowl = [];

  function mkSwan() {
    const g = new THREE.Group();
    const body = new THREE.SphereGeometry(0.46, 10, 8); body.scale(1, 0.58, 1.55); body.translate(0, 0.18, 0);
    const tail = new THREE.ConeGeometry(0.16, 0.5, 6); tail.rotateX(-1.1); tail.translate(0, 0.34, -0.72);
    const neck = new THREE.CylinderGeometry(0.07, 0.1, 0.62, 7); neck.rotateX(0.28); neck.translate(0, 0.62, 0.52);
    const head = new THREE.SphereGeometry(0.115, 8, 6); head.translate(0, 0.93, 0.62);
    const white = new THREE.Mesh(mergeGeos([body, tail, neck, head]), swanMat);
    white.matrixAutoUpdate = false;
    g.add(white);
    const beak = new THREE.Mesh(boxGeo(0.08, 0.05, 0.2, 0, 0.9, 0.76), beakMat);
    beak.matrixAutoUpdate = false; g.add(beak);
    return g;
  }
  function mkDuck() {
    const g = new THREE.Group();
    const body = new THREE.SphereGeometry(0.24, 9, 7); body.scale(1, 0.62, 1.5); body.translate(0, 0.1, 0);
    const tail = new THREE.ConeGeometry(0.1, 0.24, 6); tail.rotateX(-1.2); tail.translate(0, 0.2, -0.4);
    const bm = new THREE.Mesh(mergeGeos([body, tail]), duckMat); bm.matrixAutoUpdate = false; g.add(bm);
    const head = new THREE.SphereGeometry(0.1, 8, 6); head.translate(0, 0.36, 0.3);
    const hm = new THREE.Mesh(head, duckHeadMat); hm.matrixAutoUpdate = false; g.add(hm);
    const beak = new THREE.Mesh(boxGeo(0.07, 0.04, 0.14, 0, 0.34, 0.41), beakMat); beak.matrixAutoUpdate = false; g.add(beak);
    return g;
  }
  const swanSpots = [[-150, 150], [-180, 250], [-200, 60], [-192, 236], [-150, 160], [-240, 120]];
  swanSpots.forEach(([ax, az], i) => {
    const g = mkSwan();
    const sc = 1.25 + rand() * 0.35;
    g.scale.setScalar(sc);
    group.add(g);
    waterfowl.push({ g, ax, az, rx: 2.5 + rand() * 3.5, rz: 1.8 + rand() * 2.5, ws: (0.05 + rand() * 0.05) * (rand() < 0.5 ? -1 : 1), ph: rand() * TAU, sc, bob: 0.04, kind: 'swan', i });
  });
  const duckSpots = [[-90, 200], [-90, 206], [-96, 196], [-180, -60], [-186, -54], [-250, -120], [-244, -124], [-250, -112], [-140, -220], [-134, -214]];
  duckSpots.forEach(([ax, az]) => {
    const g = mkDuck();
    const sc = 0.95 + rand() * 0.3;
    g.scale.setScalar(sc);
    group.add(g);
    waterfowl.push({ g, ax, az, rx: 1.6 + rand() * 2.6, rz: 1.2 + rand() * 2.0, ws: (0.08 + rand() * 0.08) * (rand() < 0.5 ? -1 : 1), ph: rand() * TAU, sc, bob: 0.025, kind: 'duck' });
  });

  // -------------------------------------------------------------------------
  // birds
  // -------------------------------------------------------------------------
  const birdGeo = (() => {
    const g = new THREE.BufferGeometry();
    const v = new Float32Array([
      0, 0, 0.55, -1.05, 0.14, -0.35, -0.14, 0, -0.06,
      0, 0, 0.55, 0.14, 0, -0.06, 1.05, 0.14, -0.35,
      0, 0, 0.55, -0.14, 0, -0.06, 0, 0, -0.5,
      0, 0, 0.55, 0, 0, -0.5, 0.14, 0, -0.06,
    ]);
    g.setAttribute('position', new THREE.BufferAttribute(v, 3));
    g.computeVertexNormals();
    return g;
  })();
  const birdMat = new THREE.MeshStandardMaterial({ color: '#2b3136', roughness: 0.9, side: THREE.DoubleSide });
  const NB = 26;
  const birdMesh = new THREE.InstancedMesh(birdGeo, birdMat, NB);
  birdMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  birdMesh.frustumCulled = false;
  group.add(birdMesh);
  const birds = [];
  for (let i = 0; i < NB; i++) {
    birds.push({
      ph: rand() * TAU,
      r: 18 + rand() * 52,
      h: rand() * 22,
      w: (0.16 + rand() * 0.1) * (rand() < 0.5 ? -1 : 1),
      flap: 6.5 + rand() * 3,
      sc: 0.9 + rand() * 0.7,
      dy: rand() * TAU,
    });
  }
  const HOME = { x: -160, z: 120, y: 36 };
  const flock = { cx: HOME.x, cz: HOME.z, cy: HOME.y, spread: 1, rise: 0, age: 99 };

  // -------------------------------------------------------------------------
  // knowledge plaza fountain spray
  // -------------------------------------------------------------------------
  const FX = 72, FZ = 97, FY0 = 3.06;
  const NF = 58;
  const fMat = new THREE.MeshStandardMaterial({
    color: '#e8f6fb', emissive: '#bfe4f0', emissiveIntensity: 0.4, roughness: 0.2,
    transparent: true, opacity: 0.62, depthWrite: false,
  });
  const fMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 6, 5), fMat, NF);
  fMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  fMesh.frustumCulled = false;
  fMesh.renderOrder = 3;
  group.add(fMesh);
  const fParts = [];
  for (let i = 0; i < NF; i++) {
    if (i < 22) {
      fParts.push({ jet: 'c', u0: rand(), sp: 0.95 + rand() * 0.25, a: rand() * TAU, dr: rand() * 0.5 });
    } else {
      const j = i % 6;
      fParts.push({ jet: 'r', u0: rand(), sp: 1.0 + rand() * 0.3, a: (j / 6) * TAU + 0.3, dr: 0.15 + rand() * 0.3 });
    }
  }

  // -------------------------------------------------------------------------
  // fireflies (night only)
  // -------------------------------------------------------------------------
  const FF = 150;
  const ffBase = new Float32Array(FF * 3);
  const ffPh = new Float32Array(FF);
  const ffPos = new Float32Array(FF * 3);
  const ffAreas = [[-560, -150, 90], [-160, 250, 110], [-260, 60, 80], [-480, 100, 70], [50, 90, 70]];
  for (let i = 0; i < FF; i++) {
    const [cx, cz, r] = ffAreas[i % ffAreas.length];
    const a = rand() * TAU, rr = Math.sqrt(rand()) * r;
    ffBase[i * 3] = cx + Math.cos(a) * rr;
    ffBase[i * 3 + 1] = 1.5 + rand() * 4.5;
    ffBase[i * 3 + 2] = cz + Math.sin(a) * rr;
    ffPh[i] = rand() * TAU;
  }
  const ffGeo = new THREE.BufferGeometry();
  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
  const ffMat = new THREE.PointsMaterial({
    color: '#ffdf9a', size: 1.1, sizeAttenuation: true, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const fireflies = new THREE.Points(ffGeo, ffMat);
  fireflies.frustumCulled = false;
  group.add(fireflies);

  // -------------------------------------------------------------------------
  // state + triggers
  // -------------------------------------------------------------------------
  const dyn = { fountain: 0, sprint: 0, flash: 0, scatter: 0 };
  const BIRD_SPOTS = {
    library: [-150, 95], waterhall: [-112, 266], lake: [-170, 150], longbridge: [-255, 225],
    hill: [-602, -165], qizhi: [300, 215], teach1: [-100, 245], gjc: [-519, -458],
    eastgate: [640, -300], admin: [200, 330],
  };
  const FOUNTAIN_SPOTS = new Set(['knowledge', 'overview']);
  const FLASH_SPOTS = new Set(['qingchun']);
  const SPRINT_SPOTS = new Set(['gym', 'stadium', 'stadium2']);

  function burstBirds(key) {
    const spot = BIRD_SPOTS[key];
    if (!spot) return;
    flock.cx = spot[0]; flock.cz = spot[1]; flock.cy = 26;
    flock.age = 0; flock.spread = 0.35; flock.rise = 1;
    dyn.scatter = 9;
  }
  function trigger(key) {
    if (!key) return false;
    if (BIRD_SPOTS[key]) burstBirds(key);
    if (FOUNTAIN_SPOTS.has(key)) dyn.fountain = 9;
    if (FLASH_SPOTS.has(key)) dyn.flash = 26;
    if (SPRINT_SPOTS.has(key)) dyn.sprint = 12;
    return true;
  }

  // -------------------------------------------------------------------------
  // per-frame update
  // -------------------------------------------------------------------------
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _scl = new THREE.Vector3();
  const _eul = new THREE.Euler();
  const _m = new THREE.Matrix4();
  const _sp = { x: 0, z: 0, y: 0, tx: 0, tz: 1 };
  const _sp2 = { x: 0, z: 0, y: 0, tx: 0, tz: 1 };
  let T = 0;
  let lastFlashScreen = false;

  function setInst(mesh, i, x, y, z, yaw, roll, sc) {
    _pos.set(x, y, z);
    _eul.set(0, yaw, roll, 'YXZ');
    _quat.setFromEuler(_eul);
    _scl.set(sc, sc, sc);
    _m.compose(_pos, _quat, _scl);
    mesh.setMatrixAt(i, _m);
  }

  function update(dt, env) {
    dt = Math.min(Math.max(dt, 0), 0.06);
    T += dt;
    const night = env ? env.night : 0;
    if (dyn.fountain > 0) dyn.fountain -= dt;
    if (dyn.sprint > 0) dyn.sprint -= dt;
    if (dyn.flash > 0) dyn.flash -= dt;
    if (dyn.scatter > 0) dyn.scatter -= dt;

    // ---- pedestrians ----
    let idx = 0;
    for (const d of pedDefs) {
      const rt = d.rt;
      let s, fwd;
      const raw = d.s0 + d.speed * T;
      if (d.ping) {
        const m = raw % (2 * rt.len);
        if (m < rt.len) { s = m; fwd = 1; } else { s = 2 * rt.len - m; fwd = -1; }
      } else {
        s = (d.dir > 0 ? 1 : -1) * raw; fwd = 1;
      }
      routePoint(rt, s * fwd, _sp);
      const tx = _sp.tx * fwd, tz = _sp.tz * fwd;
      const x = _sp.x - tz * d.off, z = _sp.z + tx * d.off;
      const step = T * d.speed * 3.6 + d.ph;
      const bob = Math.abs(Math.sin(step)) * 0.045 * d.sc;
      const roll = Math.sin(step) * 0.055;
      const yaw = Math.atan2(tx, tz);
      const y0 = _sp.y + 0.04 + bob;
      setInst(pedBody, idx, x, y0, z, yaw, roll, d.sc);
      setInst(pedHead, idx, x, y0, z, yaw, roll, d.sc);
      setInst(pedLegs, idx, x, y0, z, yaw, roll, d.sc);
      idx++;
    }
    // flashmob dancers on qingchun plaza
    for (let i = 0; i < FLASH_N; i++) {
      const d = flashDefs[i];
      if (dyn.flash > 0) {
        const a = d.a + T * 0.42;
        const x = -485 + Math.cos(a) * 7.2, z = 314 + Math.sin(a) * 7.2;
        const jump = 0.07 + Math.abs(Math.sin(T * 3.4 + d.ph)) * 0.28;
        const yaw = Math.atan2(-Math.sin(a), Math.cos(a));
        setInst(pedBody, idx, x, jump, z, yaw, Math.sin(T * 3.4 + d.ph) * 0.22, d.sc);
        setInst(pedHead, idx, x, jump, z, yaw, Math.sin(T * 3.4 + d.ph) * 0.22, d.sc);
        setInst(pedLegs, idx, x, jump, z, yaw, 0, d.sc);
        lastFlashScreen = true;
      } else {
        setInst(pedBody, idx, 0, -5, 0, 0, 0, 0.0001);
        setInst(pedHead, idx, 0, -5, 0, 0, 0, 0.0001);
        setInst(pedLegs, idx, 0, -5, 0, 0, 0, 0.0001);
      }
      idx++;
    }
    pedBody.instanceMatrix.needsUpdate = true;
    pedHead.instanceMatrix.needsUpdate = true;
    pedLegs.instanceMatrix.needsUpdate = true;

    // ---- cyclists ----
    for (let i = 0; i < cycDefs.length; i++) {
      const d = cycDefs[i];
      const raw = d.s0 + d.speed * T;
      const m = raw % (2 * d.rt.len);
      let s, fwd;
      if (m < d.rt.len) { s = m; fwd = 1; } else { s = 2 * d.rt.len - m; fwd = -1; }
      routePoint(d.rt, s * fwd, _sp);
      const tx = _sp.tx * fwd, tz = _sp.tz * fwd;
      const x = _sp.x - tz * d.off, z = _sp.z + tx * d.off;
      const lean = Math.sin(T * 2.2 + d.ph) * 0.05;
      setInst(cycMesh, i, x, _sp.y + 0.03, z, Math.atan2(tx, tz), lean, d.sc);
    }
    cycMesh.instanceMatrix.needsUpdate = true;

    // ---- joggers ----
    const sprintOn = dyn.sprint > 0;
    for (let i = 0; i < trackDefs.length; i++) {
      const d = trackDefs[i];
      const sp = d.speed * (sprintOn ? 1.65 : 1);
      stadiumPoint(d, d.s0 + sp * T, _sp);
      const step = T * sp * 3.2 + d.ph;
      const bob = Math.abs(Math.sin(step)) * 0.07 * d.sc;
      const roll = Math.sin(step) * 0.07;
      const yaw = Math.atan2(_sp.tx, _sp.tz);
      setInst(runBody, i, _sp.x, 0.12 + bob, _sp.z, yaw, roll, d.sc);
      setInst(runHead, i, _sp.x, 0.12 + bob, _sp.z, yaw, roll, d.sc);
      setInst(runLegs, i, _sp.x, 0.12 + bob, _sp.z, yaw, roll, d.sc);
    }
    runBody.instanceMatrix.needsUpdate = true;
    runHead.instanceMatrix.needsUpdate = true;
    runLegs.instanceMatrix.needsUpdate = true;

    // ---- buses ----
    for (const b of buses) {
      b.s = (b.s + b.speed * dt) % busRoute.len;
      routePoint(busRoute, b.s, _sp);
      routePoint(busRoute, b.s + 3.0, _sp2);
      const tx = _sp2.x - _sp.x, tz = _sp2.z - _sp.z;
      const l = Math.hypot(tx, tz) || 1;
      const nx = tx / l, nz = tz / l;
      const px = _sp.x - nz * 2.6, pz = _sp.z + nx * 2.6;
      // smooth the pitch from the bridge arch slope
      const slope = (_sp2.y - _sp.y) / 3.0;
      b.g.position.set(px, _sp.y, pz);
      b.g.rotation.set(-Math.atan(slope) * 0.85, Math.atan2(nx, nz), 0, 'YXZ');
    }

    // ---- waterfowl ----
    const scatter = dyn.scatter > 0 ? 2.2 : 1;
    for (const w of waterfowl) {
      const a = w.ph + T * w.ws * scatter;
      const x = w.ax + Math.cos(a) * w.rx;
      const z = w.az + Math.sin(a) * w.rz;
      const vx = -Math.sin(a) * w.ws * scatter * w.rx;
      const vz = Math.cos(a) * w.ws * scatter * w.rz;
      w.g.position.set(x, 0.09 + Math.sin(T * 1.8 + w.ph) * w.bob, z);
      w.g.rotation.y = Math.atan2(vx, vz);
    }

    // ---- birds ----
    const flare = flock.age < 14;
    if (flare) {
      flock.age += dt;
      const k = Math.min(1, flock.age / 9);
      flock.cx += (HOME.x - flock.cx) * dt * 0.25;
      flock.cz += (HOME.z - flock.cz) * dt * 0.25;
      flock.cy = lerp(26, 62, k * 0.9);
      flock.spread = 0.35 + k * 1.25;
    } else {
      flock.cx += (HOME.x - flock.cx) * dt * 0.3;
      flock.cz += (HOME.z - flock.cz) * dt * 0.3;
      flock.cy = HOME.y;
      flock.spread = 1;
    }
    for (let i = 0; i < NB; i++) {
      const b = birds[i];
      const a = b.ph + T * b.w * (flare ? 2.1 : 1) * (1 / flock.spread) * 1.4;
      const rr = b.r * flock.spread * (flare ? 0.7 : 1);
      const x = flock.cx + Math.cos(a) * rr;
      const z = flock.cz + Math.sin(a) * rr;
      const y = flock.cy + b.h * (0.55 + 0.45 * Math.sin(T * 0.5 + b.dy)) * (flare ? 1 + flock.age * 0.03 : 1);
      const vx = -Math.sin(a) * Math.sign(b.w), vz = Math.cos(a) * Math.sign(b.w);
      const yaw = Math.atan2(vx, vz);
      const roll = Math.sin(T * b.flap + b.ph) * 0.5;
      setInst(birdMesh, i, x, y, z, yaw, roll, b.sc * 1.5);
    }
    birdMesh.instanceMatrix.needsUpdate = true;

    // ---- fountain spray ----
    const boost = dyn.fountain > 0 ? 1 : 0;
    for (let i = 0; i < NF; i++) {
      const p = fParts[i];
      const period = 1.15;
      const u = ((T * p.sp / period + p.u0) % 1 + 1) % 1;
      let x, y, z, sc;
      if (p.jet === 'c') {
        const vmax = boost ? 6.4 : 4.3;
        const dr = p.dr * (1 + boost * 0.35);
        x = FX + Math.cos(p.a) * dr * u * 1.8;
        z = FZ + Math.sin(p.a) * dr * u * 1.8;
        y = FY0 + 4 * vmax * u * (1 - u) * 0.92;
        sc = Math.sin(Math.PI * u) * 1.15 + 0.2;
      } else {
        const vmax = boost ? 2.9 : 1.85;
        const reach = (boost ? 3.9 : 2.5);
        x = FX + Math.cos(p.a) * (1.35 + (0.4 + u) * reach * 0.75);
        z = FZ + Math.sin(p.a) * (1.35 + (0.4 + u) * reach * 0.75);
        y = FY0 - 0.05 + 4 * vmax * u * (1 - u) * 0.92;
        sc = Math.sin(Math.PI * u) * 0.9 + 0.15;
      }
      _pos.set(x, y, z);
      _quat.identity();
      _scl.set(sc, sc * 1.3, sc);
      _m.compose(_pos, _quat, _scl);
      fMesh.setMatrixAt(i, _m);
    }
    fMesh.instanceMatrix.needsUpdate = true;

    // ---- fireflies ----
    ffMat.opacity = night * (0.62 + 0.25 * Math.sin(T * 1.7));
    if (night > 0.02) {
      for (let i = 0; i < FF; i++) {
        const ph = ffPh[i];
        ffPos[i * 3] = ffBase[i * 3] + Math.sin(T * 0.5 + ph) * 2.4 + Math.sin(T * 1.3 + ph * 2) * 0.7;
        ffPos[i * 3 + 1] = ffBase[i * 3 + 1] + Math.sin(T * 0.8 + ph * 1.7) * 0.9;
        ffPos[i * 3 + 2] = ffBase[i * 3 + 2] + Math.cos(T * 0.45 + ph) * 2.4 + Math.cos(T * 1.1 + ph * 3) * 0.7;
      }
      ffGeo.attributes.position.needsUpdate = true;
    }
  }

  return {
    group,
    update,
    trigger,
    burstBirds,
    busRouteLen: busRoute ? busRoute.len : 0,
    counts: {
      peds: pedDefs.length, cyclists: cycDefs.length, joggers: trackDefs.length,
      buses: buses.length, waterfowl: waterfowl.length, birds: NB, fountain: NF,
    },
    debug: () => ({
      ...dyn,
      flashVisible: lastFlashScreen,
      busesAt: buses.map((b) => {
        routePoint(busRoute, b.s, _sp);
        return [Math.round(_sp.x), Math.round(_sp.z)];
      }),
    }),
  };
}
