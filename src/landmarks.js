import * as THREE from 'three';
import { M } from './materials.js';
import {
  getGroundMat, qingchunTexture, knowledgeTexture, pavingTexture,
  makePlaqueTexture,
} from './textures.js';
import {
  buildRibbon, buildVerticalRibbon, mergeGeos, shapeFromXZ,
  mulberry32, TAU, pointInRing, pointAlong, polylineLength,
} from './utils.js';
import { boxGeo, cylinderGeo, xf, hipRoofGeo, Instancer } from './arch.js';

const cache = new Map();
function cached(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

function stripTex(key, w, h, draw) {
  return cached('tex:' + key, () => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  });
}

function staticMesh(geo, mat, cast = true, receive = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  m.matrixAutoUpdate = false;
  m.updateMatrix();
  return m;
}

function addTo(g, geo, mat, cast = true, receive = true) {
  if (!geo) return null;
  const m = staticMesh(geo, mat, cast, receive);
  g.add(m);
  return m;
}

function addMerged(g, geos, mat, cast = true, receive = true) {
  const merged = mergeGeos(geos.filter(Boolean));
  if (merged) addTo(g, merged, mat, cast, receive);
}

// ---------------------------------------------------------------------------
// materials
// ---------------------------------------------------------------------------
function bridgeDeckMat() {
  return cached('mat:bridge-deck', () => {
    const map = stripTex('bridge-deck', 256, 256, (d, W, H) => {
      const rnd = mulberry32(2024);
      d.fillStyle = '#d0c9ba';
      d.fillRect(0, 0, W, H);
      const tile = 64;
      for (let y = 0; y < H; y += tile) {
        for (let x = 0; x < W; x += tile) {
          d.fillStyle = rnd() < 0.5 ? 'rgba(255,250,240,0.10)' : 'rgba(90,80,64,0.07)';
          d.fillRect(x + 1, y + 1, tile - 2, tile - 2);
          d.strokeStyle = 'rgba(96,86,70,0.26)';
          d.lineWidth = 1.5;
          d.strokeRect(x + 0.5, y + 0.5, tile, tile);
        }
      }
      for (let i = 0; i < 160; i++) {
        d.fillStyle = rnd() < 0.5 ? 'rgba(70,60,46,0.05)' : 'rgba(255,252,244,0.06)';
        d.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 14, 1 + rnd() * 3);
      }
    });
    return new THREE.MeshStandardMaterial({ map, roughness: 0.9, envMapIntensity: 0.25 });
  });
}

const railMat = () => cached('mat:bridge-rail', () => new THREE.MeshStandardMaterial({
  color: '#eeece4', roughness: 0.6, side: THREE.DoubleSide, envMapIntensity: 0.5,
}));
const pierMat = () => cached('mat:bridge-pier', () => new THREE.MeshStandardMaterial({ color: '#b9b5aa', roughness: 0.9 }));
const gateStone = () => cached('mat:gate-stone', () => new THREE.MeshStandardMaterial({ color: '#ded3bd', roughness: 0.82, envMapIntensity: 0.25 }));
const gateStoneWarm = () => cached('mat:gate-warm', () => new THREE.MeshStandardMaterial({ color: '#d3c6ac', roughness: 0.85 }));
const gateStoneDark = () => cached('mat:gate-dark', () => new THREE.MeshStandardMaterial({ color: '#b9ad95', roughness: 0.9 }));
const plaqueBackMat = () => cached('mat:plaque-back', () => new THREE.MeshStandardMaterial({ color: '#1c2925', roughness: 0.5, metalness: 0.25 }));
const pathMat = () => cached('mat:hill-path', () => new THREE.MeshStandardMaterial({ color: '#cfc7b4', roughness: 0.94, envMapIntensity: 0.2 }));
const rockMat = () => cached('mat:rock', () => new THREE.MeshStandardMaterial({ color: '#96938a', roughness: 0.96 }));
const woodRed = () => cached('mat:wood-red', () => new THREE.MeshStandardMaterial({ color: '#8c4030', roughness: 0.72 }));
const woodBeam = () => cached('mat:wood-beam', () => new THREE.MeshStandardMaterial({ color: '#5f3a2c', roughness: 0.8 }));
const glowLampMat = () => cached('mat:lamp-glow', () => {
  const m = new THREE.MeshStandardMaterial({
    color: '#f4ecd9', roughness: 0.4, emissive: new THREE.Color('#ffdf9e'), emissiveIntensity: 0,
  });
  m.userData.nightGlow = 3.0;
  return m;
});

const plaqueMats = new Map();
function plaqueMat(text, opts = {}) {
  const key = text + JSON.stringify(opts);
  if (!plaqueMats.has(key)) {
    const map = makePlaqueTexture(text, opts);
    const mat = new THREE.MeshStandardMaterial({
      map, roughness: 0.5, metalness: 0.15,
      emissive: new THREE.Color(0xffffff), emissiveMap: map, emissiveIntensity: 0,
      transparent: opts.bg === 'transparent',
    });
    mat.name = 'plaque-' + text;
    mat.userData.emBase = 0.65;
    plaqueMats.set(key, mat);
  }
  return plaqueMats.get(key);
}

function plaquePlane(text, w, h, opts, x, y, z, ry = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), plaqueMat(text, opts));
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.matrixAutoUpdate = false;
  m.updateMatrix();
  return m;
}

function tagGroup(g, id, pickables) {
  g.userData.landmarkId = id;
  g.traverse((o) => {
    if (o.isMesh) {
      o.userData.landmarkId = id;
      if (pickables) pickables.push(o);
    }
  });
}

// ---------------------------------------------------------------------------
// long bridge
// ---------------------------------------------------------------------------
function offsetPolyline(pts, off) {
  const n = pts.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const l = Math.hypot(dx, dz) || 1;
    out.push([pts[i][0] - (dz / l) * off, pts[i][1] + (dx / l) * off]);
  }
  return out;
}

function buildLongBridge(root, lb, pickables) {
  const g = new THREE.Group();
  g.name = 'long-bridge';
  const deckGeos = [], railGeos = [], pierGeos = [], poleGeos = [], glowGeos = [];
  const Y = 0.21, T = 1.26;

  for (let di = 0; di < lb.decks.length; di++) {
    const deck = lb.decks[di];
    const pts = deck.pts;
    const w = deck.width, hw = w / 2;
    const inner = di === 0 ? -1 : 1;
    const outer = -inner;

    deckGeos.push(buildRibbon(pts, w, { y: Y, uvScale: 1 / w, acrossV: true }));

    // outer parapet, full length
    railGeos.push(buildVerticalRibbon(pts, outer * (hw - 0.14), Y, T, { uvScale: 0.2 }));
    railGeos.push(buildRibbon(offsetPolyline(pts, outer * (hw - 0.14)), 0.34, { y: T + 0.03, uvScale: 0.2 }));

    // inner parapet, split at the cross-link attachments
    const linkPts = (lb.links || []).map((l) => (di === 0 ? l.b : l.a));
    const idxs = [];
    for (const lp of linkPts) {
      let bi = 0, bd = 1e9;
      pts.forEach((p, i) => {
        const dd = Math.hypot(p[0] - lp[0], p[1] - lp[1]);
        if (dd < bd) { bd = dd; bi = i; }
      });
      if (bd < 2 && !idxs.includes(bi)) idxs.push(bi);
    }
    idxs.sort((a, b) => a - b);
    const parts = idxs.length
      ? [pts.slice(0, idxs[0] + 1), pts.slice(idxs[idxs.length - 1])]
      : [pts];
    for (const part of parts) {
      if (part.length < 2) continue;
      railGeos.push(buildVerticalRibbon(part, inner * (hw - 0.14), Y, T, { uvScale: 0.2 }));
      railGeos.push(buildRibbon(offsetPolyline(part, inner * (hw - 0.14)), 0.34, { y: T + 0.03, uvScale: 0.2 }));
    }

    // piers
    const L = polylineLength(pts);
    for (let s = 26; s < L - 8; s += 38) {
      const p = pointAlong(pts, s);
      const nx = -p.tz, nz = p.tx;
      pierGeos.push(cylinderGeo(0.5, 0.64, 1.45, p.x + nx * 1.35, -1.24, p.z + nz * 1.35, 12));
      pierGeos.push(cylinderGeo(0.5, 0.64, 1.45, p.x - nx * 1.35, -1.24, p.z - nz * 1.35, 12));
      pierGeos.push(boxGeo(6.1, 0.3, 1.02, p.x, -0.05, p.z, Math.atan2(-p.tx, -p.tz)));
    }

    // lamps along the outer edge
    for (let s = 14; s < L - 6; s += 34) {
      const p = pointAlong(pts, s);
      const nx = -p.tz * outer, nz = p.tx * outer;
      const lx = p.x + nx * (hw - 0.5);
      const lz = p.z + nz * (hw - 0.5);
      poleGeos.push(cylinderGeo(0.06, 0.1, 3.5, lx, Y, lz, 8));
      poleGeos.push(boxGeo(0.22, 0.18, 0.22, lx, Y + 0.16, lz));
      poleGeos.push(boxGeo(0.07, 0.07, 0.9, lx + nx * 0.36, Y + 3.42, lz + nz * 0.36, Math.atan2(nx, nz)));
      glowGeos.push(boxGeo(0.32, 0.26, 0.32, lx + nx * 0.72, Y + 3.3, lz + nz * 0.72));
    }

    // end landings
    for (const end of [pts[0], pts[pts.length - 1]]) {
      const ry = Math.atan2(-(pts[1][1] - pts[0][1]), pts[1][0] - pts[0][0]);
      pierGeos.push(boxGeo(7.4, 0.26, 6.6, end[0], 0.11, end[1], ry));
    }
  }

  // cross links
  for (const link of lb.links || []) {
    const seg = [link.a, link.b];
    deckGeos.push(buildRibbon(seg, 2.9, { y: Y, uvScale: 1 / 3, acrossV: true }));
    for (const off of [-1.31, 1.31]) {
      railGeos.push(buildVerticalRibbon(seg, off, Y, T, { uvScale: 0.3 }));
      railGeos.push(buildRibbon(offsetPolyline(seg, off), 0.32, { y: T + 0.03, uvScale: 0.3 }));
    }
  }

  addMerged(g, deckGeos, bridgeDeckMat(), true, true);
  addMerged(g, railGeos, railMat(), true, true);
  addMerged(g, pierGeos, pierMat(), true, true);
  addMerged(g, poleGeos, M.lampPole, true, false);
  addMerged(g, glowGeos, glowLampMat(), false, false);

  root.add(g);
  tagGroup(g, 'longbridge', pickables);
  return g;
}

// ---------------------------------------------------------------------------
// gates
// ---------------------------------------------------------------------------
function archWallGeo(width, height, depth, arches) {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  shape.lineTo(width / 2, height);
  shape.lineTo(-width / 2, height);
  shape.closePath();
  for (const a of arches) {
    const r = a.w / 2;
    const sp = a.h - r;
    const hole = new THREE.Path();
    hole.moveTo(a.x - r, 0);
    hole.lineTo(a.x - r, sp);
    hole.absarc(a.x, sp, r, Math.PI, 0, true);
    hole.lineTo(a.x + r, 0);
    hole.closePath();
    shape.holes.push(hole);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 16 });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

const GATE_ROT = { eastgate: 0.658, southgate: 0.243, swgate: 0.236, seg: 0.68 };

function gateGroup(gate) {
  const g = new THREE.Group();
  g.name = 'gate-' + gate.id;
  g.position.set(gate.x, 0.1, gate.z);
  g.rotation.y = GATE_ROT[gate.id] ?? gate.rot ?? 0;
  g.matrixAutoUpdate = false;
  g.updateMatrix();
  return g;
}

function buildEastGate(root, gate, pickables) {
  const g = gateGroup(gate);
  const depth = 4.8;
  const W = 30, H = 10.6;
  const arches = [
    { x: 0, w: 7.4, h: 7.6 },
    { x: -9.6, w: 5.2, h: 6.0 },
    { x: 9.6, w: 5.2, h: 6.0 },
  ];
  addTo(g, archWallGeo(W, H, depth, arches), gateStone(), true, true);
  addTo(g, boxGeo(W + 1.4, 0.85, depth + 0.8, 0, 0.425, 0), gateStoneDark(), true, true);

  // archivolt trims on both faces
  const trims = [];
  for (const a of arches) {
    const r = a.w / 2, sp = a.h - r;
    for (const zs of [-1, 1]) {
      const z = zs * (depth / 2 + 0.02);
      trims.push(boxGeo(0.56, sp + 0.1, 0.34, a.x - r - 0.2, (sp + 0.1) / 2, z));
      trims.push(boxGeo(0.56, sp + 0.1, 0.34, a.x + r + 0.2, (sp + 0.1) / 2, z));
      const tor = new THREE.TorusGeometry(r + 0.2, 0.29, 6, 22, Math.PI);
      tor.translate(a.x, sp, z);
      trims.push(tor);
      trims.push(boxGeo(0.6, 0.66, 0.4, a.x, sp + r + 0.13, z + zs * 0.08));
    }
  }
  addMerged(g, trims, gateStoneWarm(), true, true);

  // cornice and bracket band
  addTo(g, boxGeo(W + 1.8, 0.7, depth + 0.9, 0, H + 0.35, 0), gateStoneWarm(), true, true);
  addTo(g, boxGeo(W + 3.0, 0.42, depth + 2.0, 0, H + 0.9, 0), gateStone(), true, false);
  const brackets = [];
  for (let i = -5; i <= 5; i++) brackets.push(boxGeo(0.32, 0.4, depth + 2.2, i * 2.9, H + 1.3, 0));
  addMerged(g, brackets, gateStoneWarm(), true, false);

  // tiled hip roof
  const roofBaseY = H + 1.5;
  const roofW = W + 4.6, roofD = depth + 2.6, rise = 2.75;
  addTo(g, xf(hipRoofGeo(roofW, roofD, rise, { overhang: 1.7, ridgeFrac: 0.34 }), 0, roofBaseY, 0), M.tileDark, true, true);
  const ridgeHalf = (roofW - roofD) / 2 + roofD * 0.34 * 0.45;
  addTo(g, boxGeo(ridgeHalf * 2 + 0.8, 0.5, 0.72, 0, roofBaseY + rise + 0.14, 0), M.tileDark, true, false);
  const orn = [];
  for (const sx of [-1, 1]) {
    const bx = new THREE.BoxGeometry(1.1, 0.4, 0.5);
    bx.rotateZ(sx * 0.62);
    bx.translate(sx * (ridgeHalf + 0.55), roofBaseY + rise + 0.6, 0);
    orn.push(bx);
    const fin = new THREE.SphereGeometry(0.24, 10, 8);
    fin.translate(sx * (ridgeHalf + 0.9), roofBaseY + rise + 0.95, 0);
    orn.push(fin);
  }
  addMerged(g, orn, M.gold, true, false);
  addTo(g, boxGeo(1.15, 0.55, 1.0, 0, roofBaseY + rise + 0.42, 0), M.tileDarkRidge);
  const jewel = new THREE.SphereGeometry(0.34, 12, 10);
  jewel.translate(0, roofBaseY + rise + 0.92, 0);
  addTo(g, jewel, M.gold, true, false);

  // eave corner upturns
  const hw = roofW / 2 + 1.7, hd = roofD / 2 + 1.7;
  const tips = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const tb = new THREE.BoxGeometry(1.2, 0.2, 0.3);
      tb.rotateZ(sx * 0.5);
      tb.translate(sx * (hw - 0.4), roofBaseY + 0.3, sz * (hd - 0.25));
      tips.push(tb);
    }
  }
  addMerged(g, tips, M.gold, false, false);

  // wings and end posts
  const wings = [];
  const caps = [];
  for (const sx of [-1, 1]) {
    wings.push(boxGeo(6.6, 3.7, 1.5, sx * 18.2, 1.85, 0));
    caps.push(boxGeo(7.2, 0.3, 2.0, sx * 18.2, 3.85, 0));
    wings.push(boxGeo(1.15, 4.7, 2.0, sx * 21.7, 2.35, 0));
    caps.push(boxGeo(1.5, 0.34, 2.5, sx * 21.7, 4.85, 0));
  }
  addMerged(g, wings, gateStone(), true, true);
  addMerged(g, caps, gateStoneWarm(), true, true);

  // plaque (both faces)
  for (const zs of [1, -1]) {
    addTo(g, boxGeo(7.9, 2.35, 0.32, 0, 9.3, zs * 2.57), plaqueBackMat(), false, false);
    const borders = [];
    borders.push(boxGeo(8.0, 0.13, 0.12, 0, 9.3 + 1.16, zs * 2.78));
    borders.push(boxGeo(8.0, 0.13, 0.12, 0, 9.3 - 1.16, zs * 2.78));
    borders.push(boxGeo(0.13, 2.45, 0.12, 3.94, 9.3, zs * 2.78));
    borders.push(boxGeo(0.13, 2.45, 0.12, -3.94, 9.3, zs * 2.78));
    addMerged(g, borders, M.gold, false, false);
    g.add(plaquePlane('四川大学', 7.3, 1.86, { w: 1024, h: 288, bg: '#182623', color: '#e9c77f' }, 0, 9.3, zs * 2.76, zs > 0 ? 0 : Math.PI));
  }

  // aprons both sides
  addTo(g, boxGeo(42, 0.16, 11, 0, 0.1, 10.2), M.stoneLight, false, true);
  addTo(g, boxGeo(42, 0.16, 10, 0, 0.1, -9.8), M.stoneLight, false, true);

  root.add(g);
  tagGroup(g, gate.id, pickables);
}

function buildSouthGate(root, gate, pickables, small = false) {
  const g = gateGroup(gate);
  const W = small ? 1.8 : 2.8;
  const Hh = small ? 5.6 : 9.0;
  const px = small ? 4.9 : 8.6;
  const pz = small ? 2.2 : 3.4;
  const beamW = small ? 12.8 : 21.4;
  const beamH = small ? 1.05 : 1.6;
  const beamD = small ? 2.2 : 3.2;
  const beamY = small ? 6.15 : 9.85;
  const text = gate.text || '四川大学';
  const stone = gateStone(), warm = gateStoneWarm();

  for (const sx of [-1, 1]) {
    addTo(g, boxGeo(W + 0.6, 0.8, pz + 0.6, sx * px, 0.4, 0), gateStoneDark(), true, true);
    addTo(g, boxGeo(W, Hh, pz, sx * px, Hh / 2 + 0.5, 0), stone, true, true);
    addTo(g, boxGeo(W + 0.45, 0.32, pz + 0.5, sx * px, Hh + 0.7, 0), warm, true, true);
    // vertical groove accents
    addTo(g, boxGeo(0.28, Hh * 0.52, 0.1, sx * px, 0.5 + Hh * 0.3, pz / 2 + 0.02), warm, false, false);
    addTo(g, boxGeo(0.28, Hh * 0.52, 0.1, sx * px, 0.5 + Hh * 0.3, -pz / 2 - 0.02), warm, false, false);
  }
  addTo(g, boxGeo(beamW, beamH, beamD, 0, beamY, 0), stone, true, true);
  addTo(g, boxGeo(beamW + 0.8, 0.3, beamD + 0.5, 0, beamY + beamH / 2 + 0.16, 0), warm, true, true);
  addTo(g, boxGeo(beamW + 0.5, 0.08, beamD + 0.3, 0, beamY - beamH / 2 - 0.05, 0), M.gold, false, false);

  // side walls & posts
  const wallLen = small ? 2.2 : 4.6;
  const wallH = small ? 1.9 : 2.6;
  for (const sx of [-1, 1]) {
    const wx = sx * (beamW / 2 + wallLen / 2 + 1.1);
    addTo(g, boxGeo(wallLen, wallH, 1.1, wx, wallH / 2 + 0.1, 0), stone, true, true);
    addTo(g, boxGeo(wallLen + 0.4, 0.24, 1.5, wx, wallH + 0.22, 0), warm, true, true);
    addTo(g, boxGeo(0.8, wallH + 1.0, 1.4, sx * (beamW / 2 + wallLen + 1.5), (wallH + 1.0) / 2 + 0.1, 0), gateStoneDark(), true, true);
    addTo(g, boxGeo(1.05, 0.26, 1.7, sx * (beamW / 2 + wallLen + 1.5), wallH + 1.22, 0), warm, true, true);
  }

  // plaques
  const pw = small ? 4.0 : 6.9, ph = small ? 0.9 : 1.55;
  for (const zs of [1, -1]) {
    addTo(g, boxGeo(pw + 0.5, ph + 0.35, 0.16, 0, beamY, zs * (beamD / 2 + 0.06)), plaqueBackMat(), false, false);
    g.add(plaquePlane(text, pw, ph, {
      w: 1024, h: text.length > 2 ? 200 : 288, bg: '#1a2724', color: '#e8c57c',
    }, 0, beamY, zs * (beamD / 2 + 0.15), zs > 0 ? 0 : Math.PI));
  }

  // platform
  addTo(g, boxGeo(beamW + 12, 0.12, 9, 0, 0.07, 0), M.stoneLight, false, true);

  // guard booth for the main south gate
  if (!small) {
    const bx = 12.8, bz = -4.4;
    addTo(g, boxGeo(4.4, 0.2, 4.0, bx, 0.12, bz), gateStoneDark(), true, true);
    addTo(g, boxGeo(4.0, 3.3, 3.6, bx, 1.85, bz), M.white, true, true);
    addTo(g, boxGeo(4.7, 0.28, 4.3, bx, 3.62, bz), M.concreteDark, true, true);
    addTo(g, boxGeo(3.4, 1.15, 0.08, bx, 2.25, bz + 1.82), M.solar, false, false);
    addTo(g, boxGeo(0.08, 1.15, 2.6, bx + 2.02, 2.25, bz), M.solar, false, false);
  }

  root.add(g);
  tagGroup(g, gate.id, pickables);
}

function buildPylonGate(root, gate, pickables) {
  const g = gateGroup(gate);
  const py = 3.8, ph = 6.8;
  for (const sx of [-1, 1]) {
    addTo(g, boxGeo(1.9, 0.6, 1.9, sx * py, 0.3, 0), gateStoneDark(), true, true);
    addTo(g, boxGeo(1.4, ph, 1.4, sx * py, ph / 2 + 0.6, 0), gateStone(), true, true);
    addTo(g, boxGeo(1.7, 0.28, 1.7, sx * py, ph + 0.74, 0), gateStoneWarm(), true, true);
    const fin = new THREE.SphereGeometry(0.3, 10, 8);
    fin.translate(sx * py, ph + 1.2, 0);
    addTo(g, fin, M.gold, true, false);
  }
  addTo(g, boxGeo(10.4, 1.0, 1.5, 0, ph + 0.3, 0), gateStone(), true, true);
  addTo(g, boxGeo(10.9, 0.22, 1.9, 0, ph + 0.9, 0), gateStoneWarm(), true, true);
  for (const zs of [1, -1]) {
    addTo(g, boxGeo(4.4, 1.16, 0.14, 0, ph + 0.3, zs * 0.82), plaqueBackMat(), false, false);
    g.add(plaquePlane(gate.text || '江安校区', 4.0, 0.8, {
      w: 1024, h: 220, bg: '#182623', color: '#e9c77f',
    }, 0, ph + 0.3, zs * 0.9, zs > 0 ? 0 : Math.PI));
  }
  // metro totem
  addTo(g, boxGeo(0.9, 2.6, 0.9, 8.8, 1.3, 2.2), cached('mat:metro-blue', () => new THREE.MeshStandardMaterial({ color: '#1c5a9a', roughness: 0.55, metalness: 0.2 })), true, true);
  g.add(plaquePlane('地铁 · 江安站', 2.2, 0.62, {
    w: 640, h: 180, bg: '#1c5a9a', color: '#ffffff', border: false,
  }, 8.8, 1.9, 2.66, 0));
  root.add(g);
  tagGroup(g, gate.id, pickables);
}

function buildGates(root, data, pickables) {
  for (const gate of data.gates || []) {
    try {
      if (gate.type === 'arch') buildEastGate(root, gate, pickables);
      else if (gate.type === 'modern') buildSouthGate(root, gate, pickables, false);
      else if (gate.type === 'modern_small') buildSouthGate(root, gate, pickables, true);
      else if (gate.type === 'pylon') buildPylonGate(root, gate, pickables);
    } catch (e) {
      console.warn('gate build failed:', gate.id, e);
    }
  }
}

// ---------------------------------------------------------------------------
// hill
// ---------------------------------------------------------------------------
export function hillHeightAt(hill, x, z) {
  const dx = x - hill.cx, dz = z - hill.cz;
  const c = Math.cos(hill.rot), s = Math.sin(hill.rot);
  const u = dx * c + dz * s;
  const v = -dx * s + dz * c;
  const r2 = (u / hill.rx) ** 2 + (v / hill.rz) ** 2;
  if (r2 >= 1) return 0;
  return hill.height * (1 - r2) ** 2;
}

const BASE_Y = 0.056;

function buildPavilion(parent, hill, pickables) {
  const g = new THREE.Group();
  g.name = 'hill-pavilion';
  g.position.set(hill.cx, BASE_Y + hill.height, hill.cz);
  g.rotation.y = hill.rot;
  g.matrixAutoUpdate = false;
  g.updateMatrix();

  const plat = new THREE.CylinderGeometry(4.15, 4.55, 0.55, 6);
  plat.translate(0, 0.27, 0);
  addTo(g, plat, M.stoneLight, true, true);
  addTo(g, boxGeo(2.6, 0.16, 0.85, 5.0, 0.12, 0), M.stoneLight, true, true);
  addTo(g, boxGeo(3.0, 0.16, 0.85, 5.85, -0.02, 0), M.stoneLight, true, true);

  const cols = [], beams = [], bench = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU + Math.PI / 6;
    const cx = Math.cos(a) * 2.9, cz = Math.sin(a) * 2.9;
    cols.push(boxGeo(0.3, 3.38, 0.3, cx, 0.55 + 1.69, cz));
    cols.push(cylGeoBase(0.26, 0.2, cx, 0.55, cz));
    // ring bench
    const ba = a + Math.PI / 6;
    const bx = Math.cos(ba) * 2.2, bz = Math.sin(ba) * 2.2;
    const ry = -ba - Math.PI / 2;
    bench.push(boxGeo(2.5, 0.12, 0.5, bx, 0.98, bz, ry));
    const dx = -Math.sin(ba), dz = Math.cos(ba);
    for (const s of [-0.92, 0.92]) {
      bench.push(boxGeo(0.2, 0.42, 0.44, bx + dx * s, 0.76, bz + dz * s, ry));
    }
  }
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU + Math.PI / 6;
    const mid = a + Math.PI / 6;
    const r = 2.9 * Math.cos(Math.PI / 6);
    beams.push(boxGeo(2.9, 0.26, 0.2, Math.cos(mid) * r, 3.7, Math.sin(mid) * r, -mid - Math.PI / 2));
    beams.push(boxGeo(2.9, 0.18, 0.16, Math.cos(mid) * r, 3.35, Math.sin(mid) * r, -mid - Math.PI / 2));
  }
  addMerged(g, cols, woodRed(), true, true);
  addMerged(g, beams, woodBeam(), true, true);
  addMerged(g, bench, M.wood, true, true);

  const roof = new THREE.CylinderGeometry(0.2, 5.3, 2.35, 6, 1);
  roof.rotateY(Math.PI / 6);
  roof.translate(0, 0.55 + 3.3 + 1.17 + 0.08, 0);
  addTo(g, roof, M.tileDark, true, true);
  const eave = new THREE.CylinderGeometry(5.38, 5.38, 0.2, 6, 1, true);
  eave.rotateY(Math.PI / 6);
  eave.translate(0, 3.95, 0);
  addTo(g, eave, cached('mat:eave-dark', () => new THREE.MeshStandardMaterial({
    color: '#5a3b2d', roughness: 0.8, side: THREE.DoubleSide,
  })), true, false);

  const tips = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU + Math.PI / 6;
    const tb = new THREE.BoxGeometry(1.1, 0.16, 0.24);
    tb.rotateZ(0.42);
    tb.rotateY(-a);
    tb.translate(Math.cos(a) * 5.05, 4.12, Math.sin(a) * 5.05);
    tips.push(tb);
  }
  addMerged(g, tips, woodBeam(), true, false);

  const fin = new THREE.SphereGeometry(0.4, 14, 12);
  fin.translate(0, 6.48, 0);
  addTo(g, fin, M.gold, true, false);
  addTo(g, cylinderGeo(0.03, 0.09, 1.0, 0, 6.55, 0, 8), M.gold, true, false);
  const fin2 = new THREE.SphereGeometry(0.18, 10, 8);
  fin2.translate(0, 7.62, 0);
  addTo(g, fin2, M.gold, true, false);

  parent.add(g);
  tagGroup(g, 'hill', pickables);
  return g;
}

function cylGeoBase(rt, rb, x, y, z) {
  const geo = new THREE.CylinderGeometry(rt, rb, 0.18, 12);
  geo.translate(x, y + 0.09, z);
  return geo;
}

function buildHill(root, hill, pickables) {
  const g = new THREE.Group();
  g.name = 'hill-bugaoshan';

  const nx = 72, nz = 52;
  const ex = hill.rx * 1.16, ez = hill.rz * 1.16;
  const pos = [], uv = [], idx = [];
  const c = Math.cos(hill.rot), s = Math.sin(hill.rot);
  for (let j = 0; j <= nz; j++) {
    const v = -ez + (2 * ez * j) / nz;
    for (let i = 0; i <= nx; i++) {
      const u = -ex + (2 * ex * i) / nx;
      const wx = hill.cx + c * u - s * v;
      const wz = hill.cz + s * u + c * v;
      const h = hillHeightAt(hill, wx, wz);
      pos.push(wx, BASE_Y + h - (h === 0 ? 0.012 : 0), wz);
      uv.push(wx, wz);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const cc = a + nx + 1;
      const d = cc + 1;
      idx.push(a, cc, b, b, cc, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  addTo(g, geo, getGroundMat('forest'), false, true);

  // winding path to the summit
  const pathPts = [], pathY = [];
  const a0 = 2.35;
  for (let i = 0; i <= 34; i++) {
    const t = i / 34;
    const ang = a0 + t * 2.15;
    const rad = 0.96 - t * 0.88;
    const u = hill.rx * rad * Math.cos(ang);
    const v = hill.rz * rad * Math.sin(ang);
    const wx = hill.cx + c * u - s * v;
    const wz = hill.cz + s * u + c * v;
    pathPts.push([wx, wz]);
    pathY.push(BASE_Y + hillHeightAt(hill, wx, wz) + 0.03);
  }
  // final spur onto the platform
  pathPts.push([hill.cx + c * 5.6, hill.cz + s * 5.6]);
  pathY.push(BASE_Y + hill.height + 0.2);
  const pathGeo = buildRibbon(pathPts, 2.3, { yFn: (i) => pathY[i], uvScale: 0.2 });
  addTo(g, pathGeo, pathMat(), false, true);

  // summit pavilion
  buildPavilion(g, hill, null);

  // rocks along the foot and path
  const rock = new Instancer(new THREE.DodecahedronGeometry(1, 0), rockMat());
  const rnd = mulberry32(4242);
  for (let i = 0; i < 16; i++) {
    const ang = rnd() * TAU;
    const rad = 0.82 + rnd() * 0.28;
    const u = hill.rx * rad * Math.cos(ang);
    const v = hill.rz * rad * Math.sin(ang);
    const wx = hill.cx + c * u - s * v;
    const wz = hill.cz + s * u + c * v;
    const sc = 0.5 + rnd() * 1.0;
    rock.add(wx, BASE_Y + hillHeightAt(hill, wx, wz) + 0.2 * sc, wz, sc * 1.3, sc * 0.75, sc, rnd() * TAU, new THREE.Color().setHSL(0.1, 0.06, 0.5 + rnd() * 0.14), 0.2, 0.2);
  }
  rock.build(g, { cast: true, receive: true, name: 'hill-rocks' });

  // name stone at the path start
  const sp = pathPts[0];
  const outX = sp[0] - hill.cx, outZ = sp[1] - hill.cz;
  const ol = Math.hypot(outX, outZ) || 1;
  const rx = sp[0] + (outX / ol) * 2.2, rz = sp[1] + (outZ / ol) * 2.2;
  const rh = BASE_Y + hillHeightAt(hill, rx, rz);
  const stoneGeo = new THREE.DodecahedronGeometry(1.15, 0);
  stoneGeo.scale(1.25, 0.85, 0.7);
  stoneGeo.rotateY(Math.atan2(outX, outZ));
  stoneGeo.translate(rx, rh + 0.62, rz);
  addTo(g, stoneGeo, rockMat(), true, true);
  g.add(plaquePlane('不高山', 1.35, 0.52, {
    w: 512, h: 200, bg: 'transparent', color: '#f2e7cc', border: false,
  }, rx + (outX / ol) * 0.72, rh + 0.86, rz + (outZ / ol) * 0.72, Math.atan2(outX, outZ)));

  root.add(g);
  tagGroup(g, 'hill', pickables);
  return g;
}

// ---------------------------------------------------------------------------
// plazas
// ---------------------------------------------------------------------------
function bboxRing(ring) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [x, z] of ring) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  return { x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 };
}

function plazaMaterial(style) {
  return cached('mat:plaza-' + style, () => {
    let map;
    if (style === 'qingchun') map = qingchunTexture();
    else if (style === 'knowledge') map = knowledgeTexture();
    else map = pavingTexture(style === 'axis' ? 'axis' : 'paving');
    return new THREE.MeshStandardMaterial({ map, roughness: 0.9, envMapIntensity: 0.25 });
  });
}

function plazaGeometry(outer, holes, y, uvFn) {
  const geo = new THREE.ShapeGeometry(shapeFromXZ(outer, holes));
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y, 0);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const [u, v] = uvFn(pos.getX(i), pos.getZ(i));
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  return geo;
}

function lampPostGeos(x, z, posts, lamps, h = 4.3) {
  const y0 = 0.15;
  posts.push(cylinderGeo(0.065, 0.11, h, x, y0, z, 8));
  posts.push(boxGeo(0.4, 0.14, 0.4, x, y0 + 0.1, z));
  posts.push(boxGeo(0.42, 0.06, 0.42, x, y0 + h + 0.46, z));
  lamps.push(boxGeo(0.3, 0.46, 0.3, x, y0 + h + 0.24, z));
}

function benchGeos(x, z, ry, stone) {
  stone.push(boxGeo(2.1, 0.12, 0.56, x, 0.56, z, ry));
  stone.push(boxGeo(0.22, 0.4, 0.48, x - Math.sin(ry) * 0.72, 0.35, z - Math.cos(ry) * 0.72, ry));
  stone.push(boxGeo(0.22, 0.4, 0.48, x + Math.sin(ry) * 0.72, 0.35, z + Math.cos(ry) * 0.72, ry));
}

function addFountain(g) {
  const y0 = 0.148;
  const gx = 72, gz = 97;
  const stone = [], water = [];
  const wall = new THREE.CylinderGeometry(3.0, 3.18, 0.6, 36);
  wall.translate(gx, y0 + 0.3, gz);
  stone.push(wall);
  const rim = new THREE.TorusGeometry(3.06, 0.13, 8, 40);
  rim.rotateX(Math.PI / 2);
  rim.translate(gx, y0 + 0.62, gz);
  stone.push(rim);
  const wdisc = new THREE.CircleGeometry(2.88, 36);
  wdisc.rotateX(-Math.PI / 2);
  wdisc.translate(gx, y0 + 0.56, gz);
  water.push(wdisc);
  stone.push(cylinderGeo(0.34, 0.5, 1.2, gx, y0 + 0.5, gz, 14));
  const bowl = new THREE.CylinderGeometry(1.5, 0.95, 0.32, 22);
  bowl.translate(gx, y0 + 1.72, gz);
  stone.push(bowl);
  const bw = new THREE.CircleGeometry(1.42, 24);
  bw.rotateX(-Math.PI / 2);
  bw.translate(gx, y0 + 1.9, gz);
  water.push(bw);
  stone.push(cylinderGeo(0.12, 0.17, 0.85, gx, y0 + 1.9, gz, 10));
  const b2 = new THREE.CylinderGeometry(0.62, 0.32, 0.2, 16);
  b2.translate(gx, y0 + 2.9, gz);
  stone.push(b2);
  const b2w = new THREE.CircleGeometry(0.56, 16);
  b2w.rotateX(-Math.PI / 2);
  b2w.translate(gx, y0 + 3.0, gz);
  water.push(b2w);
  const jet = new THREE.ConeGeometry(0.16, 1.15, 8, 1, true);
  jet.translate(gx, y0 + 3.65, gz);
  water.push(jet);
  addMerged(g, stone, M.stoneLight, true, true);
  const wm = cached('mat:fountain-water', () => new THREE.MeshStandardMaterial({
    color: '#cfebf2', transparent: true, opacity: 0.62, roughness: 0.1,
    metalness: 0.05, envMapIntensity: 1.2, side: THREE.DoubleSide,
  }));
  addMerged(g, water, wm, false, false);
}

function buildPlazas(root, data, pickables) {
  for (const p of data.plazas || []) {
    const outer = p.outer || [];
    if (outer.length < 3) continue;
    const holes = p.holes || [];
    const g = new THREE.Group();
    g.name = 'plaza-' + p.id;
    const bb = bboxRing(outer);
    const posts = [], lamps = [], stone = [];

    let uvFn;
    if (p.style === 'qingchun' || p.style === 'knowledge') {
      const size = Math.max(bb.w, bb.d) * 1.02;
      uvFn = (x, z) => [0.5 + (x - bb.cx) / size, 0.5 + (z - bb.cz) / size];
    } else if (p.style === 'axis') {
      const p1 = outer[0], p2 = outer[1], p4 = outer[3];
      let e1x = p2[0] - p1[0], e1z = p2[1] - p1[1];
      const l1 = Math.hypot(e1x, e1z) || 1;
      e1x /= l1; e1z /= l1;
      let e2x = p4[0] - p1[0], e2z = p4[1] - p1[1];
      const l2 = Math.hypot(e2x, e2z) || 1;
      e2x /= l2; e2z /= l2;
      uvFn = (x, z) => {
        const dx = x - p1[0], dz = z - p1[1];
        return [(dx * e1x + dz * e1z) / l1, (dx * e2x + dz * e2z) / l2];
      };
    } else {
      uvFn = (x, z) => [x / 2.4, z / 2.4];
    }

    addTo(g, plazaGeometry(outer, holes, 0.148, uvFn), plazaMaterial(p.style), false, true);

    if (p.style === 'qingchun') {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU + 0.18;
        const lx = bb.cx + Math.cos(a) * 46, lz = bb.cz + Math.sin(a) * 46;
        if (pointInRing(lx, lz, outer)) lampPostGeos(lx, lz, posts, lamps, 4.6);
        const bx = bb.cx + Math.cos(a) * 38, bz = bb.cz + Math.sin(a) * 38;
        if (pointInRing(bx, bz, outer)) benchGeos(bx, bz, -a - Math.PI / 2, stone);
      }
    } else if (p.style === 'knowledge') {
      addFountain(g);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * TAU + Math.PI / 4;
        const lx = bb.cx + Math.cos(a) * 20, lz = bb.cz + Math.sin(a) * 20;
        if (pointInRing(lx, lz, outer)) lampPostGeos(lx, lz, posts, lamps, 4.2);
        const bx = bb.cx + Math.cos(a) * 7.4, bz = bb.cz + Math.sin(a) * 7.4;
        if (pointInRing(bx, bz, outer)) benchGeos(bx, bz, -a - Math.PI / 2, stone);
      }
    } else if (p.style === 'axis') {
      const p1 = outer[0], p2 = outer[1], p4 = outer[3];
      const e1 = [p2[0] - p1[0], p2[1] - p1[1]];
      const e2 = [p4[0] - p1[0], p4[1] - p1[1]];
      const at = (u, v) => [p1[0] + e1[0] * u + e2[0] * v, p1[1] + e1[1] * u + e2[1] * v];
      for (const [u, v] of [[0.1, 0.12], [0.9, 0.12], [0.1, 0.88], [0.9, 0.88]]) {
        const [x, z] = at(u, v);
        lampPostGeos(x, z, posts, lamps, 4.4);
      }
      const ry1 = Math.atan2(-e1[1], e1[0]);
      for (const [u, v] of [[0.3, 0.09], [0.7, 0.09], [0.3, 0.91], [0.7, 0.91]]) {
        const [x, z] = at(u, v);
        benchGeos(x, z, ry1, stone);
      }
    }
    addMerged(g, posts, M.lampPole, true, false);
    addMerged(g, lamps, glowLampMat(), false, false);
    addMerged(g, stone, M.stoneLight, true, true);
    root.add(g);
    if (p.id === 'qingchun' || p.id === 'knowledge') tagGroup(g, p.id, pickables);
  }
}

// ---------------------------------------------------------------------------
export function buildLandmarks(scene, data) {
  const root = new THREE.Group();
  root.name = 'landmarks';
  const pickables = [];
  try {
    if (data.longBridge && data.longBridge.decks) buildLongBridge(root, data.longBridge, pickables);
  } catch (e) {
    console.warn('long bridge failed:', e);
  }
  try {
    buildGates(root, data, pickables);
  } catch (e) {
    console.warn('gates failed:', e);
  }
  try {
    if (data.hill) buildHill(root, data.hill, pickables);
  } catch (e) {
    console.warn('hill failed:', e);
  }
  try {
    buildPlazas(root, data, pickables);
  } catch (e) {
    console.warn('plazas failed:', e);
  }
  scene.add(root);
  return { group: root, pickables };
}