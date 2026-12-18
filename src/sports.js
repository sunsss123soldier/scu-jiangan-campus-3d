import * as THREE from 'three';
import { M } from './materials.js';
import { canvasTex } from './textures.js';
import { mergeGeos, mulberry32, TAU, shapeFromXZ } from './utils.js';
import { boxGeo, cylinderGeo, localRing } from './arch.js';

const cache = new Map();
function cached(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

function tex(key, w, h, draw) {
  return cached('tex:' + key, () => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const d = c.getContext('2d');
    draw(d, w, h);
    return canvasTex(c, { repeat: false, clamp: true });
  });
}

// ---------------------------------------------------------------------------
// canvas painters
// ---------------------------------------------------------------------------
function stadiumPath(d, cx, cy, half, R) {
  d.beginPath();
  d.moveTo(cx - half, cy - R);
  d.lineTo(cx + half, cy - R);
  d.arc(cx + half, cy, R, -Math.PI / 2, Math.PI / 2);
  d.lineTo(cx - half, cy + R);
  d.arc(cx - half, cy, R, Math.PI / 2, (Math.PI * 3) / 2);
  d.closePath();
}

function drawMowing(d, x, y, w, h, n, c1 = '#5f9d52', c2 = '#569148') {
  for (let i = 0; i < n; i++) {
    d.fillStyle = i % 2 ? c1 : c2;
    d.fillRect(x + (w * i) / n, y, w / n + 1, h);
  }
}

function drawFootballLines(d, x, y, w, h, lenM, widM, lw = 3.4) {
  const sx = w / lenM, sy = h / widM;
  const cx = x + w / 2, cy = y + h / 2;
  d.save();
  d.strokeStyle = 'rgba(250,249,241,0.9)';
  d.fillStyle = 'rgba(250,249,241,0.9)';
  d.lineWidth = lw;
  d.lineJoin = 'round';
  d.strokeRect(x, y, w, h);
  d.beginPath(); d.moveTo(cx, y); d.lineTo(cx, y + h); d.stroke();
  d.beginPath(); d.arc(cx, cy, 9.15 * sy, 0, TAU); d.stroke();
  d.beginPath(); d.arc(cx, cy, lw * 0.95, 0, TAU); d.fill();
  const arcA = Math.acos((16.5 - 11) / 9.15);
  for (const side of [0, 1]) {
    const kx = side ? x + w - 16.5 * sx : x;
    d.strokeRect(kx, cy - 20.16 * sy, 16.5 * sx, 40.32 * sy);
    const gx = side ? x + w - 5.5 * sx : x;
    d.strokeRect(gx, cy - 9.16 * sy, 5.5 * sx, 18.32 * sy);
    const spotX = side ? x + w - 11 * sx : x + 11 * sx;
    d.beginPath(); d.arc(spotX, cy, lw * 0.8, 0, TAU); d.fill();
    d.beginPath();
    if (side === 0) d.arc(x + 11 * sx, cy, 9.15 * sy, -arcA, arcA);
    else d.arc(x + w - 11 * sx, cy, 9.15 * sy, Math.PI - arcA, Math.PI + arcA);
    d.stroke();
    for (const s of [-1, 1]) {
      d.beginPath();
      const gx0 = side ? x + w : x, gy0 = cy + s * h / 2;
      if (side === 0) d.arc(gx0, gy0, 1.0 * sy, s > 0 ? -Math.PI / 2 : 0, s > 0 ? 0 : Math.PI / 2);
      else d.arc(gx0, gy0, 1.0 * sy, s > 0 ? Math.PI : Math.PI / 2, s > 0 ? Math.PI * 1.5 : Math.PI);
      d.stroke();
    }
  }
  d.restore();
}

function trackTexture(key, W, H, opt) {
  return tex(key, W, H, (d) => {
    const rnd = mulberry32(opt.seed || 551);
    d.fillStyle = '#c2bbaa';
    d.fillRect(0, 0, W, H);
    for (let i = 0; i < 380; i++) {
      d.fillStyle = rnd() < 0.5 ? 'rgba(80,70,56,0.05)' : 'rgba(255,250,238,0.06)';
      d.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 22, 1 + rnd() * 4);
    }
    for (let i = 0; i < 40; i++) {
      d.strokeStyle = 'rgba(90,84,74,0.10)';
      d.lineWidth = 1.2;
      const x = rnd() * W, y = rnd() * H;
      d.beginPath(); d.moveTo(x, y); d.lineTo(x + 30 + rnd() * 90, y + (rnd() - 0.5) * 30); d.stroke();
    }
    const cx = W / 2, cy = H / 2;
    const s = opt.s, half = opt.half * s, R = opt.R * s;
    const lanes = opt.lanes, lw = opt.laneW * s;
    // track base
    stadiumPath(d, cx, cy, half, R);
    d.fillStyle = '#ac4a36';
    d.fill();
    // subtle lane tone bands
    for (let k = 0; k < lanes; k++) {
      stadiumPath(d, cx, cy, half, R - (k + 0.5) * lw);
      d.fillStyle = k % 2 ? 'rgba(255,130,90,0.10)' : 'rgba(70,18,10,0.08)';
      d.fill();
    }
    // white lane lines
    for (let k = 0; k <= lanes; k++) {
      stadiumPath(d, cx, cy, half, R - k * lw);
      d.strokeStyle = 'rgba(252,247,238,0.9)';
      d.lineWidth = k === 0 || k === lanes ? 3.2 : 2.0;
      d.stroke();
    }
    // start/finish line marks across lanes (subtle)
    d.strokeStyle = 'rgba(252,247,238,0.75)';
    d.lineWidth = 2.4;
    d.beginPath(); d.moveTo(cx, cy - R); d.lineTo(cx, cy - R + lanes * lw); d.stroke();
    // infield
    const Rin = R - lanes * lw;
    const rinM = opt.R - lanes * opt.laneW;
    stadiumPath(d, cx, cy, half, Rin);
    d.save();
    d.clip();
    const fx0 = cx - half - Rin, fy0 = cy - Rin;
    drawMowing(d, fx0, fy0, (half + Rin) * 2, Rin * 2, 12);
    // extra cross mowing tint
    for (let i = 0; i < 140; i++) {
      d.fillStyle = rnd() < 0.5 ? 'rgba(30,70,26,0.05)' : 'rgba(190,220,130,0.045)';
      d.fillRect(fx0 + rnd() * (half + Rin) * 2, fy0 + rnd() * Rin * 2, 4 + rnd() * 24, 2 + rnd() * 5);
    }
    const fw = opt.fb.len * s, fh = opt.fb.wid * s;
    drawFootballLines(d, cx - fw / 2, cy - fh / 2, fw, fh, opt.fb.len, opt.fb.wid, 3.2);
    d.restore();
    // D-shape warm-up arcs on apron (football training marks)
    if (opt.apronArcs) {
      d.strokeStyle = 'rgba(250,248,240,0.55)';
      d.lineWidth = 2;
      for (const sx of [-1, 1]) {
        d.beginPath();
        d.arc(cx + sx * (half + R + 10), cy, R * 0.6, sx > 0 ? Math.PI / 2 : -Math.PI / 2, sx > 0 ? Math.PI * 1.5 : Math.PI / 2);
        d.stroke();
      }
    }
  });
}

function pitchTexture() {
  return tex('pitch', 1024, 644, (d, W, H) => {
    const rnd = mulberry32(773);
    d.fillStyle = '#c2bbaa';
    d.fillRect(0, 0, W, H);
    for (let i = 0; i < 220; i++) {
      d.fillStyle = rnd() < 0.5 ? 'rgba(80,70,56,0.05)' : 'rgba(255,250,238,0.06)';
      d.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 20, 1 + rnd() * 4);
    }
    const s = 9.48;
    const fx = 4 * s, fy = 2 * s, fw = 100 * s, fh = 64 * s;
    d.save();
    d.beginPath(); d.rect(fx, fy, fw, fh); d.clip();
    drawMowing(d, fx, fy, fw, fh, 14);
    for (let i = 0; i < 320; i++) {
      d.fillStyle = rnd() < 0.5 ? 'rgba(30,70,26,0.06)' : 'rgba(190,220,130,0.05)';
      d.fillRect(fx + rnd() * fw, fy + rnd() * fh, 4 + rnd() * 22, 2 + rnd() * 5);
    }
    d.restore();
    d.strokeStyle = 'rgba(120,110,92,0.5)';
    d.lineWidth = 3;
    d.strokeRect(fx, fy, fw, fh);
    drawFootballLines(d, fx, fy, fw, fh, 100, 64, 4.2);
  });
}

function basketballTexture() {
  return tex('bball', 512, 288, (d, W, H) => {
    const rnd = mulberry32(771);
    d.fillStyle = '#b35c41';
    d.fillRect(0, 0, W, H);
    for (let i = 0; i < 240; i++) {
      d.fillStyle = rnd() < 0.5 ? 'rgba(60,20,10,0.055)' : 'rgba(255,225,200,0.055)';
      d.fillRect(rnd() * W, rnd() * H, 4 + rnd() * 30, 2 + rnd() * 4);
    }
    const mx = 14, my = 12, iw = W - 2 * mx, ih = H - 2 * my, cy = H / 2;
    d.fillStyle = '#2b5d7e';
    d.fillRect(mx, my, iw, ih);
    const sh = d.createLinearGradient(0, my, 0, my + ih);
    sh.addColorStop(0, 'rgba(255,255,255,0.07)');
    sh.addColorStop(1, 'rgba(0,10,20,0.09)');
    d.fillStyle = sh;
    d.fillRect(mx, my, iw, ih);
    const px = iw / 23.8;
    const keyW = ih * 0.34, keyL = px * 5.8;
    d.fillStyle = '#b35c41';
    d.fillRect(mx, cy - keyW / 2, keyL, keyW);
    d.fillRect(W - mx - keyL, cy - keyW / 2, keyL, keyW);
    d.strokeStyle = 'rgba(250,247,240,0.92)';
    d.lineWidth = 2.8;
    d.lineJoin = 'round';
    d.strokeRect(mx, my, iw, ih);
    d.beginPath(); d.moveTo(W / 2, my); d.lineTo(W / 2, my + ih); d.stroke();
    d.beginPath(); d.arc(W / 2, cy, ih * 0.115, 0, TAU); d.stroke();
    d.fillStyle = 'rgba(250,247,240,0.92)';
    d.beginPath(); d.arc(W / 2, cy, 3, 0, TAU); d.fill();
    for (const side of [0, 1]) {
      const ex = side ? W - mx : mx;
      const dir = side ? -1 : 1;
      const kx0 = side ? W - mx - keyL : mx;
      d.strokeRect(kx0, cy - keyW / 2, keyL, keyW);
      d.beginPath(); d.arc(kx0 + (side ? 0 : keyL), cy, keyW / 2, 0, TAU); d.stroke();
      // three point arc clipped to court
      d.save();
      d.beginPath(); d.rect(mx + 1, my + 1, iw - 2, ih - 2); d.clip();
      const hoopX = ex + dir * px * 1.575;
      d.beginPath(); d.arc(hoopX, cy, px * 6.75, 0, TAU); d.stroke();
      d.restore();
      // backboard
      const bbX = ex + dir * px * 1.2;
      d.lineWidth = 4;
      d.beginPath(); d.moveTo(bbX, cy - 19); d.lineTo(bbX, cy + 19); d.stroke();
      // rim
      d.strokeStyle = '#ee7f36';
      d.lineWidth = 3.4;
      d.beginPath(); d.arc(hoopX, cy, 9, 0, TAU); d.stroke();
      d.strokeStyle = 'rgba(250,247,240,0.92)';
      d.lineWidth = 2.8;
    }
  });
}

function tennisTexture() {
  return tex('tennis', 512, 256, (d, W, H) => {
    d.fillStyle = '#3f7a59';
    d.fillRect(0, 0, W, H);
    const mx = 9, my = 10, iw = W - 2 * mx, ih = H - 2 * my;
    d.fillStyle = '#2c6385';
    d.fillRect(mx, my, iw, ih);
    d.strokeStyle = 'rgba(250,250,244,0.95)';
    d.lineWidth = 2.6;
    d.strokeRect(mx, my, iw, ih);
    const inset = ih * (1.37 / 10.97);
    d.beginPath(); d.moveTo(mx, my + inset); d.lineTo(mx + iw, my + inset); d.stroke();
    d.beginPath(); d.moveTo(mx, H - my - inset); d.lineTo(mx + iw, H - my - inset); d.stroke();
    const svc = iw * (5.485 / 23.77);
    d.beginPath(); d.moveTo(mx + svc, my + inset); d.lineTo(mx + svc, H - my - inset); d.stroke();
    d.beginPath(); d.moveTo(W - mx - svc, my + inset); d.lineTo(W - mx - svc, H - my - inset); d.stroke();
    d.beginPath(); d.moveTo(mx + svc, H / 2); d.lineTo(W - mx - svc, H / 2); d.stroke();
    d.fillStyle = 'rgba(240,244,246,0.85)';
    d.fillRect(W / 2 - 1.5, my, 3, ih);
    const rnd = mulberry32(911);
    for (let i = 0; i < 140; i++) {
      d.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,20,30,0.05)';
      d.fillRect(rnd() * W, rnd() * H, 10 + rnd() * 40, 2 + rnd() * 4);
    }
  });
}

function poolTexture(key, lanes) {
  return tex(key, 512, 256, (d, W, H) => {
    const g = d.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#3f8fae');
    g.addColorStop(0.5, '#2a7da1');
    g.addColorStop(1, '#236a8d');
    d.fillStyle = g;
    d.fillRect(0, 0, W, H);
    const rnd = mulberry32(17 + lanes * 31);
    for (let i = 0; i < 70; i++) {
      d.fillStyle = rnd() < 0.5 ? 'rgba(200,238,246,0.08)' : 'rgba(8,48,70,0.08)';
      d.beginPath();
      d.ellipse(rnd() * W, rnd() * H, 8 + rnd() * 26, 2 + rnd() * 5, 0, 0, TAU);
      d.fill();
    }
    for (let i = 1; i < lanes; i++) {
      const y = (H * i) / lanes;
      d.fillStyle = 'rgba(10,46,68,0.55)';
      d.fillRect(14, y - 2.5, W - 28, 5);
      d.fillStyle = 'rgba(232,246,250,0.7)';
      d.fillRect(14, y - 4.5, W - 28, 1.6);
    }
    d.fillStyle = 'rgba(236,248,250,0.85)';
    d.fillRect(0, 0, W, 5);
    d.fillRect(0, H - 5, W, 5);
    d.fillRect(0, 0, 4, H);
    d.fillRect(W - 4, 0, 4, H);
  });
}

// ---------------------------------------------------------------------------
// shared materials
// ---------------------------------------------------------------------------
const apronMat = () => cached('mat:apron', () => new THREE.MeshStandardMaterial({ color: '#b9b3a4', roughness: 0.95, envMapIntensity: 0.2 }));
const seatMat = () => cached('mat:seat', () => new THREE.MeshStandardMaterial({ color: '#8f4a3c', roughness: 0.75 }));
const canopyMat = () => cached('mat:canopy', () => new THREE.MeshStandardMaterial({ color: '#e4e8ea', roughness: 0.42, metalness: 0.4, envMapIntensity: 0.9, side: THREE.DoubleSide }));
const netMat = () => cached('mat:net', () => new THREE.MeshStandardMaterial({ color: '#232b2e', roughness: 0.7 }));
const rimMat = () => cached('mat:rim', () => new THREE.MeshStandardMaterial({ color: '#e0722f', roughness: 0.55, metalness: 0.2 }));
const floodMat = () => cached('mat:flood', () => {
  const m = new THREE.MeshStandardMaterial({
    color: '#dfe5e8', roughness: 0.4, metalness: 0.25,
    emissive: new THREE.Color('#ffe9b8'), emissiveIntensity: 0,
  });
  m.userData.nightGlow = 3.4;
  return m;
});
const waterMat = (key, lanes) => cached('mat:' + key, () => new THREE.MeshStandardMaterial({
  map: poolTexture(key, lanes), roughness: 0.12, metalness: 0.3, envMapIntensity: 1.3,
}));
const trackMat = (key, W, H, opt) => cached('mat:' + key, () => new THREE.MeshStandardMaterial({
  map: trackTexture(key, W, H, opt), roughness: 0.92, envMapIntensity: 0.25,
}));

// ---------------------------------------------------------------------------
// mesh helpers
// ---------------------------------------------------------------------------
function staticMesh(geo, mat, cast = true, receive = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  m.matrixAutoUpdate = false;
  m.updateMatrix();
  return m;
}

function addMerged(g, geos, mat, cast = true, receive = true) {
  const merged = mergeGeos(geos);
  if (merged) g.add(staticMesh(merged, mat, cast, receive));
}

function flatPlane(w, d, x, y, z, mat) {
  const geo = new THREE.PlaneGeometry(w, d);
  geo.rotateX(-Math.PI / 2);
  geo.translate(x, y, z);
  return staticMesh(geo, mat, false, true);
}

function polyPlane(ring, y, mat) {
  const geo = new THREE.ShapeGeometry(shapeFromXZ(ring));
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y, 0);
  return staticMesh(geo, mat, false, true);
}

// ---------------------------------------------------------------------------
// building blocks
// ---------------------------------------------------------------------------
function goalGeos(x, dir) {
  const gh = 2.44, hz = 3.66;
  const g = [];
  g.push(boxGeo(0.16, gh, 0.16, x, 0.12 + gh / 2, -hz));
  g.push(boxGeo(0.16, gh, 0.16, x, 0.12 + gh / 2, hz));
  g.push(boxGeo(0.16, 0.16, hz * 2 + 0.16, x, 0.12 + gh, 0));
  for (const s of [-1, 1]) {
    g.push(boxGeo(0.1, 1.32, 0.1, x + dir * 1.7, 0.12 + 0.66, s * hz));
    const bar = new THREE.BoxGeometry(2.06, 0.1, 0.1);
    bar.rotateZ(-dir * 0.59);
    bar.translate(x + dir * 0.85, 0.12 + gh - 0.57, s * hz);
    g.push(bar);
  }
  return g;
}

function addStand(g, opts) {
  const { len, tiers, tierH, tierD, z0, dir = 1, roof = false, x = 0 } = opts;
  const steps = [];
  const seats = [];
  let topH = 0;
  for (let t = 0; t < tiers; t++) {
    const h = (t + 1) * tierH;
    const zc = z0 + dir * (t * tierD + tierD / 2);
    steps.push(boxGeo(len, h, tierD, x, h / 2, zc));
    topH = h;
    seats.push(boxGeo(len - 3.2, 0.18, tierD * 0.48, x, h + 0.09, zc + dir * tierD * 0.12));
  }
  const totalD = tiers * tierD;
  for (const s of [-1, 1]) {
    steps.push(boxGeo(0.8, topH + 0.45, totalD, x + s * (len / 2 - 0.4), (topH + 0.45) / 2, z0 + dir * (totalD / 2)));
  }
  steps.push(boxGeo(len, topH + 0.6, 0.55, x, (topH + 0.6) / 2, z0 + dir * (totalD + 0.28)));
  addMerged(g, steps, M.concrete, true, true);
  addMerged(g, seats, seatMat(), true, true);

  if (roof) {
    const depth = totalD + 2.6;
    const zc = z0 + dir * (totalD / 2 + 0.15);
    const yc = topH + 4.5;
    const rgeo = new THREE.BoxGeometry(len + 8, 0.32, depth);
    rgeo.rotateX(-dir * 0.13);
    rgeo.translate(x, yc, zc);
    addMerged(g, [rgeo], canopyMat(), true, false);
    // front fascia beam
    const fascia = boxGeo(len + 8, 0.5, 0.28, x, yc - 0.15, z0 - dir * 1.1);
    addMerged(g, [fascia], M.whiteBright, true, false);
    const cols = [];
    const colH = topH + 4.25;
    for (const f of [-0.46, -0.23, 0, 0.23, 0.46]) {
      cols.push(cylinderGeo(0.24, 0.32, colH, x + f * len, 0, z0 + dir * (totalD + 0.05), 12));
    }
    addMerged(g, cols, M.whiteBright, true, true);
  }
}

function addFloodlights(g, list, h = 24) {
  const poles = [];
  const lamps = [];
  for (const item of list) {
    const x = item[0], z = item[1];
    const ry = item.length > 2 ? item[2] : Math.atan2(-x, -z);
    poles.push(cylinderGeo(0.16, 0.32, h, x, 0, z, 8));
    poles.push(boxGeo(5.6, 2.8, 0.3, x, h + 0.35, z, ry));
    const nx = Math.sin(ry), nz = Math.cos(ry);
    const tx = Math.cos(ry), tz = -Math.sin(ry);
    for (const c of [-1, 0, 1]) {
      for (const r of [-1, 1]) {
        const px = x + tx * c * 1.78 + nx * 0.24;
        const pz = z + tz * c * 1.78 + nz * 0.24;
        lamps.push(boxGeo(1.45, 1.0, 0.14, px, h + 0.35 + r * 0.66, pz, ry));
      }
    }
  }
  addMerged(g, poles, M.lampPole, true, true);
  addMerged(g, lamps, floodMat(), false, false);
}

// ---------------------------------------------------------------------------
// per-pitch builders
// ---------------------------------------------------------------------------
function buildStadium(g) {
  const mat = trackMat('track-stadium', 1024, 640, {
    s: 6.2, R: 42, half: 37, lanes: 8, laneW: 1.22, fb: { len: 94, wid: 58 }, seed: 551, apronArcs: true,
  });
  g.add(flatPlane(158, 96, 0, 0.122, 0, mat));
  const goals = [...goalGeos(-47, -1), ...goalGeos(47, 1)];
  addMerged(g, goals, M.whiteBright, true, false);
  // grandstands on both sides
  addStand(g, { len: 112, tiers: 3, tierH: 1.9, tierD: 2.95, z0: 48.2, dir: 1, roof: true });
  addStand(g, { len: 112, tiers: 3, tierH: 1.9, tierD: 2.95, z0: -48.2, dir: -1, roof: false });
  addFloodlights(g, [[-77, -43], [77, -43], [-77, 43], [77, 43]], 26);
}

function buildTrack2(g) {
  const mat = trackMat('track-2', 1024, 550, {
    s: 6.4, R: 42, half: 37, lanes: 8, laneW: 1.22, fb: { len: 92, wid: 56 }, seed: 552,
  });
  g.add(flatPlane(160, 84, 0, 0.122, 0, mat));
  const goals = [...goalGeos(-46, -1), ...goalGeos(46, 1)];
  addMerged(g, goals, M.whiteBright, true, false);
  addStand(g, { len: 104, tiers: 3, tierH: 1.5, tierD: 1.4, z0: 42.15, dir: 1, roof: false });
  addStand(g, { len: 72, tiers: 1, tierH: 1.2, tierD: 1.2, z0: -42.15, dir: -1, roof: false });
  addFloodlights(g, [[-76, -37], [76, -37], [-76, 37], [76, 37]], 22);
}

function buildTraining(g) {
  const mat = cached('mat:pitch', () => new THREE.MeshStandardMaterial({
    map: pitchTexture(), roughness: 0.93, envMapIntensity: 0.22,
  }));
  g.add(flatPlane(108, 68, 0, 0.12, 0, mat));
  const goals = [...goalGeos(-50, -1), ...goalGeos(50, 1)];
  addMerged(g, goals, M.whiteBright, true, false);
  addFloodlights(g, [[-55, -50], [55, -50], [-55, 50], [55, 50]], 20);
}

const COURT_CENTERS = [
  [-59, 33], [-30, 33], [-1, 33], [28, 33],
  [-59, 15], [-30, 15], [-1, 15], [28, 15],
  [-33, -4], [-3, -4], [27, -4],
  [25, -22], [25, -40], [25, -58],
];

function buildCourts(g, p) {
  const ring = localRing(p.frame, p.outer);
  g.add(polyPlane(ring, 0.114, apronMat()));
  const bb = cached('mat:bball', () => new THREE.MeshStandardMaterial({
    map: basketballTexture(), roughness: 0.86, envMapIntensity: 0.25,
  }));
  const posts = [], boards = [], rims = [];
  for (const [cx, cz] of COURT_CENTERS) {
    g.add(flatPlane(25, 13.5, cx, 0.124, cz, bb));
    for (const sx of [-1, 1]) {
      const px = cx + sx * 13.3;
      posts.push(boxGeo(0.14, 3.05, 0.14, px, 0.12 + 1.525, cz));
      posts.push(boxGeo(0.95, 0.1, 0.1, px - sx * 0.45, 0.12 + 2.95, cz));
      boards.push(boxGeo(0.08, 1.05, 1.8, px - sx * 0.92, 0.12 + 3.1, cz));
      const rim = new THREE.TorusGeometry(0.24, 0.032, 6, 12);
      rim.rotateX(Math.PI / 2);
      rim.translate(px - sx * 1.3, 0.12 + 3.05, cz);
      rims.push(rim);
    }
  }
  addMerged(g, posts, M.lampPole, true, false);
  addMerged(g, boards, M.whiteBright, true, false);
  addMerged(g, rims, rimMat(), false, false);
  addFloodlights(g, [[-70, 41], [45, 41], [45, -63], [2, -63], [-70, 7], [-13, -31]], 20);
}

function buildPool(g, p) {
  const ring = localRing(p.frame, p.outer);
  g.add(polyPlane(ring, 0.114, apronMat()));
  const pools = [
    [-33, -8, 50, 25, 'pool8', 8],
    [34, 4, 25, 16, 'pool4', 4],
    [32, 33.5, 14, 8, 'pool3', 3],
  ];
  const rims = [];
  const blocks = [];
  for (const [cx, cz, pw, pd, key, lanes] of pools) {
    g.add(flatPlane(pw, pd, cx, 0.126, cz, waterMat(key, lanes)));
    const y = 0.19, rh = 0.3, rw = 0.9;
    rims.push(boxGeo(pw + rw * 2, rh, rw, cx, y, cz - pd / 2 - rw / 2));
    rims.push(boxGeo(pw + rw * 2, rh, rw, cx, y, cz + pd / 2 + rw / 2));
    rims.push(boxGeo(rw, rh, pd, cx - pw / 2 - rw / 2, y, cz));
    rims.push(boxGeo(rw, rh, pd, cx + pw / 2 + rw / 2, y, cz));
    if (lanes === 8) {
      // starting blocks at the west end
      for (let k = 0; k < 8; k++) {
        const bz = cz - pd / 2 + ((k + 0.5) * pd) / 8;
        blocks.push(boxGeo(0.62, 0.34, 0.55, cx - pw / 2 - 1.55, 0.12 + 0.17, bz));
        blocks.push(boxGeo(0.34, 0.5, 0.42, cx - pw / 2 - 1.85, 0.12 + 0.25, bz));
      }
      // pool ladder rails as small accents along the long sides
      for (const sx of [-1, 1]) {
        for (const bz of [cz - pd * 0.25, cz + pd * 0.25]) {
          const hx = cx + sx * (pw / 2 + 0.5);
          blocks.push(boxGeo(0.07, 0.85, 0.07, hx, 0.12 + 0.42, bz - 0.22));
          blocks.push(boxGeo(0.07, 0.85, 0.07, hx, 0.12 + 0.42, bz + 0.22));
          blocks.push(boxGeo(0.07, 0.07, 0.5, hx, 0.12 + 0.84, bz));
        }
      }
    }
  }
  // spectator terrace along the east edge
  const steps = [];
  for (let t = 0; t < 2; t++) {
    steps.push(boxGeo(1.5, 0.42 + t * 0.42, 24, 64.2 + t * 1.45, (0.42 + t * 0.42) / 2, 2));
  }
  addMerged(g, rims, M.stoneLight, false, true);
  addMerged(g, blocks, M.whiteBright, true, false);
  addMerged(g, steps, M.concrete, true, true);
  addFloodlights(g, [[-58, -40], [66, -18], [-58, 25], [58, 24]], 16);
}

function buildTennis(g, p) {
  const ring = localRing(p.frame, p.outer);
  g.add(polyPlane(ring, 0.114, apronMat()));
  const tm = cached('mat:tennis', () => new THREE.MeshStandardMaterial({
    map: tennisTexture(), roughness: 0.86, envMapIntensity: 0.25,
  }));
  const nets = [], white = [];
  for (const cx of [-16.6, 16.6]) {
    for (const cz of [-25.8, -8.6, 8.6, 25.8]) {
      g.add(flatPlane(24.6, 11.9, cx, 0.124, cz, tm));
      nets.push(boxGeo(0.06, 0.8, 10.4, cx, 0.12 + 0.47, cz));
      white.push(boxGeo(0.09, 0.1, 10.4, cx, 0.12 + 0.9, cz));
      for (const s of [-1, 1]) {
        white.push(boxGeo(0.09, 1.07, 0.09, cx, 0.12 + 0.535, cz + s * 5.3));
      }
    }
  }
  // benches along the centre aisle
  for (const bz of [-30, -12, 12, 30]) {
    white.push(boxGeo(0.55, 0.09, 2.6, 0, 0.52, bz - 0.0));
    white.push(boxGeo(0.5, 0.42, 0.16, 0, 0.24, bz - 1.0));
    white.push(boxGeo(0.5, 0.42, 0.16, 0, 0.24, bz + 1.0));
  }
  addMerged(g, nets, netMat(), false, false);
  addMerged(g, white, M.whiteBright, true, false);
  addFloodlights(g, [[-41, -33], [41, -33], [-41, 33], [41, 33]], 18);
}

// ---------------------------------------------------------------------------
export function buildSports(scene, data) {
  const root = new THREE.Group();
  root.name = 'sports';
  const builders = {
    stadium: buildStadium,
    track: buildTrack2,
    training: buildTraining,
    courts: buildCourts,
    pool: buildPool,
    tennis: buildTennis,
  };
  for (const p of data.pitches || []) {
    const build = builders[p.kind];
    if (!build) continue;
    const g = new THREE.Group();
    g.name = 'pitch-' + p.kind;
    g.position.set(p.frame.cx, 0, p.frame.cz);
    g.rotation.y = p.frame.rot;
    g.matrixAutoUpdate = false;
    g.updateMatrix();
    try {
      build(g, p);
    } catch (e) {
      console.warn('pitch build failed:', p.kind, p.id, e);
    }
    root.add(g);
  }
  scene.add(root);
  return root;
}
