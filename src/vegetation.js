import * as THREE from 'three';
import { mergeGeos, TAU, pointInRing } from './utils.js';
import { Instancer } from './arch.js';
import { hillHeightAt } from './landmarks.js';

const cache = new Map();
function cached(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

function canopyMat() {
  return cached('mat:tree-canopy', () => new THREE.MeshStandardMaterial({
    color: '#ffffff', roughness: 0.88, flatShading: true, envMapIntensity: 0.18,
  }));
}

function trunkMat() {
  return cached('mat:tree-trunk', () => new THREE.MeshStandardMaterial({
    color: '#6b543d', roughness: 0.95, flatShading: true,
  }));
}

function blob(r, x, y, z, sx = 1, sy = 1, sz = 1, detail = 1) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return g;
}

function cone(r, h, y, seg = 7) {
  const g = new THREE.ConeGeometry(r, h, seg);
  g.translate(0, y, 0);
  return g;
}

function treeGeos() {
  return cached('geo:trees', () => {
    // type 0: broadleaf
    const t0 = mergeGeos([
      blob(2.15, 0, 4.35, 0, 1, 0.86, 1),
      blob(1.5, 1.15, 3.75, 0.55),
      blob(1.35, -1.05, 3.95, -0.5),
      blob(1.25, 0.15, 5.15, -0.35),
    ]);
    // type 1: conifer
    const t1 = mergeGeos([
      cone(1.75, 2.3, 3.2, 8),
      cone(1.35, 2.1, 4.55, 8),
      cone(0.9, 1.9, 5.85, 8),
    ]);
    // type 2: small ornamental
    const t2 = mergeGeos([
      blob(1.2, 0, 2.45, 0, 1.1, 0.9, 1.1),
      blob(0.85, 0.62, 1.95, 0.3),
    ]);
    // type 3: columnar
    const t3 = mergeGeos([
      blob(1.1, 0, 3.6, 0, 0.85, 2.45, 0.85),
      blob(0.75, 0.35, 2.2, 0.2),
    ]);
    return [t0, t1, t2, t3];
  });
}

function trunkGeo() {
  return cached('geo:tree-trunk', () => {
    const trunk = new THREE.CylinderGeometry(0.13, 0.23, 2.8, 6);
    trunk.translate(0, 1.4, 0);
    return trunk;
  });
}

function lotusGeos() {
  return cached('geo:lotus', () => {
    const pad = new THREE.CircleGeometry(1, 12);
    pad.rotateX(-Math.PI / 2);
    return pad;
  });
}

function flowerGeo() {
  return cached('geo:lotus-flower', () => {
    const petals = [];
    for (let k = 0; k < 2; k++) {
      const g = new THREE.ConeGeometry(0.16, 0.34, 6, 1, true);
      g.rotateZ(k === 0 ? 0.24 : -0.24);
      g.translate(0, 0.16, 0);
      petals.push(g);
    }
    const core = new THREE.SphereGeometry(0.09, 8, 6);
    core.translate(0, 0.24, 0);
    petals.push(core);
    return mergeGeos(petals);
  });
}

function reedGeo() {
  return cached('geo:reed', () => {
    const parts = [];
    for (let k = 0; k < 3; k++) {
      const p = new THREE.PlaneGeometry(0.5, 1.5);
      p.translate(0, 0.75, 0);
      p.rotateY((k / 3) * Math.PI + 0.3);
      parts.push(p);
    }
    return mergeGeos(parts);
  });
}

function lampGeos() {
  return cached('geo:street-lamp', () => {
    const pole = new THREE.CylinderGeometry(0.06, 0.1, 5.2, 7);
    pole.translate(0, 2.6, 0);
    const base = new THREE.CylinderGeometry(0.17, 0.2, 0.36, 8);
    base.translate(0, 0.18, 0);
    const cap = new THREE.ConeGeometry(0.34, 0.26, 4);
    cap.rotateY(Math.PI / 4);
    cap.translate(0, 5.68, 0);
    return mergeGeos([pole, base, cap]);
  });
}

function lampHeadGeo() {
  return cached('geo:lamp-head', () => {
    const g = new THREE.BoxGeometry(0.3, 0.44, 0.3);
    g.translate(0, 5.42, 0);
    return g;
  });
}

function cityGeo() {
  return cached('geo:city-block', () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
}

function glowMat() {
  return cached('mat:lamp-glow-v', () => {
    const m = new THREE.MeshStandardMaterial({
      color: '#f5eedb', roughness: 0.42,
      emissive: new THREE.Color('#ffd898'), emissiveIntensity: 0,
    });
    m.userData.nightGlow = 2.8;
    return m;
  });
}

export function buildVegetation(scene, data) {
  const root = new THREE.Group();
  root.name = 'vegetation';
  const hill = data.hill;
  const treeCanopies = treeGeos();

  // ----- trees -------------------------------------------------------------
  const trunk = new Instancer(trunkGeo(), trunkMat());
  const canopies = treeCanopies.map((g) => new Instancer(g, canopyMat()));
  const trunkScale = [1, 1.28, 0.68, 0.8];
  const baseShift = [0, 0, -0.25, -0.55];
  const color = new THREE.Color();
  const pool = data.waterHall ? data.waterHall.pool : null;
  for (const t of data.trees || []) {
    const x = t[0], z = t[1], type = t[2] | 0, sc = t[3] || 1, rot = t[4] || 0, ci = t[5] || 0;
    if (pool && pointInRing(x, z, pool)) continue;
    if (hill) {
      const hdx = x - hill.cx, hdz = z - hill.cz;
      const hc = Math.cos(hill.rot), hs = Math.sin(hill.rot);
      const uu = hdx * hc + hdz * hs;
      const vv = -hdx * hs + hdz * hc;
      const r2h = (uu / hill.rx) ** 2 + (vv / hill.rz) ** 2;
      if (r2h < 0.045) continue;
    }
    const h = hill ? hillHeightAt(hill, x, z) : 0;
    const y = h > 0.02 ? 0.052 + h - 0.03 : 0.072;
    const ti = Math.min(3, Math.max(0, type));
    const baseHue = ti === 1 ? 0.36 : ti === 2 ? 0.23 : 0.27;
    const hue = baseHue + (ci - 0.5) * 0.05;
    const sat = ti === 1 ? 0.4 : 0.44 + ci * 0.12;
    const light = 0.19 + ci * 0.1;
    color.setHSL((hue + 1) % 1, sat, light);
    trunk.add(x, y, z, sc * 1.02, sc * trunkScale[ti], sc * 1.02, rot, null);
    const halo = baseShift[ti];
    canopies[ti].add(x, y + halo * sc, z, sc, sc * (0.94 + ci * 0.12), sc, rot, color.clone());
  }
  trunk.build(root, { cast: true, receive: false, name: 'tree-trunks' });
  canopies.forEach((c, i) => c.build(root, { cast: true, receive: false, name: 'tree-canopy-' + i }));

  // ----- lotus -------------------------------------------------------------
  const padMat = cached('mat:lotus-pad', () => new THREE.MeshStandardMaterial({
    color: '#ffffff', roughness: 0.7, side: THREE.DoubleSide, envMapIntensity: 0.35,
  }));
  const pads = new Instancer(lotusGeos(), padMat);
  const flowers = new Instancer(flowerGeo(), cached('mat:lotus-flower', () => new THREE.MeshStandardMaterial({
    color: '#ffffff', roughness: 0.55, side: THREE.DoubleSide,
  })));
  const lc = new THREE.Color();
  const fc = new THREE.Color();
  (data.lotus || []).forEach((l, i) => {
    const x = l[0], z = l[1], size = l[2] || 0.7, phase = l[3] || 0;
    lc.setHSL(0.33 + phase * 0.03, 0.38 + phase * 0.1, 0.3 + phase * 0.1);
    pads.add(x, 0.035, z, size * 1.15, 1, size, phase * TAU, lc.clone());
    if (i % 3 === 0) {
      fc.setHSL(0.93 + phase * 0.03, 0.55, 0.68);
      flowers.add(x + 0.1, 0.05, z - 0.08, 1, 1, 1, phase * TAU, fc.clone());
    }
  });
  pads.build(root, { cast: false, receive: false, name: 'lotus-pads' });
  flowers.build(root, { cast: false, receive: false, name: 'lotus-flowers' });

  // ----- reeds -------------------------------------------------------------
  const reeds = new Instancer(reedGeo(), cached('mat:reed', () => new THREE.MeshStandardMaterial({
    color: '#ffffff', roughness: 0.85, side: THREE.DoubleSide, envMapIntensity: 0.15,
  })));
  const rc = new THREE.Color();
  for (const r of data.reeds || []) {
    const x = r[0], z = r[1], sc = r[2] || 1, phase = r[3] || 0;
    rc.setHSL(0.17 + phase * 0.06, 0.32, 0.3 + phase * 0.08);
    reeds.add(x, 0.02, z, sc * 0.9, sc * (0.9 + phase * 0.4), sc * 0.9, phase * TAU, rc.clone());
  }
  reeds.build(root, { cast: false, receive: false, name: 'reeds' });

  // ----- street lamps ------------------------------------------------------
  const poles = new Instancer(lampGeos(), cached('mat:lamp-pole-v', () => new THREE.MeshStandardMaterial({
    color: '#3d4346', roughness: 0.6, metalness: 0.4,
  })));
  const heads = new Instancer(lampHeadGeo(), glowMat());
  for (const l of data.lamps || []) {
    poles.add(l[0], 0.07, l[1], 1, 1, 1, l[2] || 0);
    heads.add(l[0], 0.07, l[1], 1, 1, 1, l[2] || 0);
  }
  poles.build(root, { cast: true, receive: false, name: 'lamp-poles' });
  heads.build(root, { cast: false, receive: false, name: 'lamp-heads' });

  // ----- outside city ------------------------------------------------------
  const city = new Instancer(cityGeo(), cached('mat:city', () => new THREE.MeshStandardMaterial({
    color: '#ffffff', roughness: 0.92,
  })));
  const cc = new THREE.Color();
  for (const b of data.cityBlocks || []) {
    const x = b[0], z = b[1], w = b[2], d = b[3], h = b[4], rot = b[5] || 0, shade = b[6] ?? 0.5;
    cc.setHSL(0.56, 0.05 + shade * 0.04, 0.34 + shade * 0.15);
    city.add(x, 0, z, w, h, d, rot, cc.clone());
  }
  city.build(root, { cast: false, receive: false, name: 'city-blocks' });

  scene.add(root);
  return { group: root };
}