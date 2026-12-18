import * as THREE from 'three';
import { mulberry32, hashStr, TAU } from './utils.js';

const texCache = new Map();
const matCache = new Map();

function mkCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function canvasTex(canvas, opts = {}) {
  const { srgb = true, repeat = true, clamp: doClamp = false } = opts;
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = doClamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------------------
// Shared facade drawing primitives
// ---------------------------------------------------------------------------
function drawGlass(d, x, y, w, h, glass, rnd) {
  const g = d.createLinearGradient(x, y, x + w * 0.45, y + h);
  g.addColorStop(0, glass[0]);
  g.addColorStop(0.45, glass[1]);
  g.addColorStop(1, glass[2]);
  d.fillStyle = g;
  d.fillRect(x, y, w, h);
  d.save();
  d.beginPath();
  d.rect(x, y, w, h);
  d.clip();
  d.fillStyle = 'rgba(255,255,255,0.13)';
  d.beginPath();
  d.moveTo(x - w * 0.35, y + h);
  d.lineTo(x + w * 0.1, y);
  d.lineTo(x + w * 0.36, y);
  d.lineTo(x - w * 0.09, y + h);
  d.closePath();
  d.fill();
  d.fillStyle = 'rgba(255,255,255,0.05)';
  d.fillRect(x + w * 0.56, y, w * 0.15, h);
  d.restore();
  if (rnd() < 0.26) {
    d.fillStyle = 'rgba(232,229,219,0.32)';
    d.fillRect(x, y, w, h * (0.2 + rnd() * 0.38));
  }
  if (rnd() < 0.18) {
    d.fillStyle = 'rgba(20,24,28,0.22)';
    d.fillRect(x, y + h * (0.45 + rnd() * 0.3), w, h * 0.22);
  }
}

function drawPane(d, x, y, w, h, glass, rnd, frame, ft = 3, mx = 1, my = 1) {
  drawGlass(d, x, y, w, h, glass, rnd);
  if (frame) {
    d.strokeStyle = frame;
    d.lineWidth = ft;
    d.strokeRect(x + ft / 2, y + ft / 2, w - ft, h - ft);
    d.lineWidth = Math.max(1.2, ft * 0.6);
    for (let i = 1; i <= mx; i++) {
      const xx = x + (w * i) / (mx + 1);
      d.beginPath();
      d.moveTo(xx, y);
      d.lineTo(xx, y + h);
      d.stroke();
    }
    for (let j = 1; j <= my; j++) {
      const yy = y + (h * j) / (my + 1);
      d.beginPath();
      d.moveTo(x, yy);
      d.lineTo(x + w, yy);
      d.stroke();
    }
  }
}

function emitPane(em, x, y, w, h, cool, strength, rnd) {
  if (w <= 0 || h <= 0) return;
  const b = 0.62 + 0.38 * strength;
  const g = em.createLinearGradient(x, y, x, y + h);
  if (cool) {
    g.addColorStop(0, `rgba(230,242,255,${b})`);
    g.addColorStop(0.55, `rgba(176,212,244,${b})`);
    g.addColorStop(1, `rgba(116,158,204,${b})`);
  } else {
    g.addColorStop(0, `rgba(255,236,188,${b})`);
    g.addColorStop(0.55, `rgba(255,199,112,${b})`);
    g.addColorStop(1, `rgba(218,143,66,${b})`);
  }
  em.fillStyle = g;
  em.fillRect(x, y, w, h);
  em.fillStyle = 'rgba(28,22,14,0.5)';
  em.fillRect(x + w * 0.5 - 1, y, 2, h);
  if (rnd() < 0.5) {
    em.fillStyle = 'rgba(40,28,14,0.42)';
    em.fillRect(x, y, w * 0.24, h);
  }
  if (rnd() < 0.3) {
    em.fillStyle = 'rgba(255,250,230,0.8)';
    em.fillRect(x + w * 0.56, y + h * 0.16, w * 0.3, h * 0.2);
  }
}

function fillBricks(d, W, H, mortar, bh = 8) {
  d.strokeStyle = mortar;
  d.lineWidth = 1;
  for (let y = 0, row = 0; y <= H; y += bh, row++) {
    d.beginPath();
    d.moveTo(0, y + 0.5);
    d.lineTo(W, y + 0.5);
    d.stroke();
    const off = row % 2 ? bh : 0;
    for (let x = off; x <= W; x += bh * 2.6) {
      d.beginPath();
      d.moveTo(x + 0.5, y);
      d.lineTo(x + 0.5, Math.min(H, y + bh));
      d.stroke();
    }
  }
}

function addWallNoise(d, W, H, rnd, alpha = 0.045) {
  for (let i = 0; i < 500; i++) {
    d.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${alpha * rnd()})` : `rgba(255,255,255,${alpha * rnd()})`;
    const w = 2 + rnd() * 14;
    d.fillRect(rnd() * W, rnd() * H, w, 1 + rnd() * 3);
  }
}

// ---------------------------------------------------------------------------
// Layouts (one tile = 4 bays x 2 floors, 512 x 256 px)
// ---------------------------------------------------------------------------
function layoutPunched(d, em, x0, y0, rnd, lit, cool, cfg) {
  const win = cfg.win || { x: 34, y: 30, w: 60, h: 62 };
  if (cfg.pilaster) {
    d.fillStyle = cfg.pilaster;
    d.fillRect(x0, y0, 9, 128);
    d.fillRect(x0 + 119, y0, 9, 128);
    d.fillStyle = 'rgba(0,0,0,0.14)';
    d.fillRect(x0 + 9, y0, 2, 128);
    d.fillRect(x0 + 117, y0, 2, 128);
  }
  if (cfg.cornice) {
    d.fillStyle = cfg.cornice;
    d.fillRect(x0, y0, 128, 5);
    d.fillStyle = 'rgba(0,0,0,0.13)';
    d.fillRect(x0, y0 + 5, 128, 2);
  }
  if (cfg.band) {
    d.fillStyle = cfg.band;
    d.fillRect(x0, y0 + 111, 128, 17);
    d.fillStyle = 'rgba(0,0,0,0.11)';
    d.fillRect(x0, y0 + 109, 128, 2);
  }
  if (cfg.surround) {
    d.fillStyle = cfg.surround;
    d.fillRect(x0 + win.x - 4, y0 + win.y - 4, win.w + 8, win.h + 8);
  }
  drawPane(d, x0 + win.x, y0 + win.y, win.w, win.h, cfg.glass, rnd, cfg.frame, cfg.ft || 3, cfg.mx ?? 1, cfg.my ?? 1);
  d.fillStyle = 'rgba(0,0,0,0.20)';
  d.fillRect(x0 + win.x - 4, y0 + win.y + win.h + 2, win.w + 8, 3);
  d.fillStyle = 'rgba(255,255,255,0.20)';
  d.fillRect(x0 + win.x - 4, y0 + win.y + win.h + 5, win.w + 8, 1.5);
  if (cfg.ac && rnd() < 0.55) {
    const ax = x0 + win.x + win.w - 20, ay = y0 + win.y + win.h + 8;
    d.fillStyle = '#d9d8d2';
    d.fillRect(ax, ay, 18, 12);
    d.fillStyle = '#8f918f';
    d.fillRect(ax + 3, ay + 3, 12, 2);
    d.fillRect(ax + 3, ay + 7, 12, 2);
    d.fillStyle = 'rgba(0,0,0,0.18)';
    d.fillRect(ax, ay + 12, 18, 2);
  }
  if (lit) emitPane(em, x0 + win.x + 1.5, y0 + win.y + 1.5, win.w - 3, win.h - 3, cool, 0.65 + 0.35 * rnd(), rnd);
}

function layoutBalcony(d, em, x0, y0, rnd, lit, cool, cfg) {
  if (cfg.pier) {
    d.fillStyle = cfg.pier;
    d.fillRect(x0, y0, 12, 128);
    d.fillRect(x0 + 116, y0, 12, 128);
    d.fillStyle = 'rgba(0,0,0,0.12)';
    d.fillRect(x0 + 12, y0, 2, 128);
    d.fillRect(x0 + 114, y0, 2, 128);
  }
  if (cfg.band) {
    d.fillStyle = cfg.band;
    d.fillRect(x0, y0, 128, 7);
  }
  const rx = x0 + 17, rw = 94, ry = y0 + 15, rh = 96;
  d.fillStyle = '#5f574f';
  d.fillRect(rx, ry, rw, rh);
  const gg = d.createLinearGradient(0, ry, 0, ry + rh);
  gg.addColorStop(0, 'rgba(0,0,0,0.48)');
  gg.addColorStop(0.6, 'rgba(0,0,0,0.2)');
  gg.addColorStop(1, 'rgba(0,0,0,0.08)');
  d.fillStyle = gg;
  d.fillRect(rx, ry, rw, rh);
  const dx = rx + 6, dw = 48, dy = ry + 8, dh = rh - 24;
  drawPane(d, dx, dy, dw, dh, cfg.glass, rnd, cfg.frame, 2.4, 1, 1);
  const wx = rx + 61, ww = 27, wy = ry + 13, wh = 42;
  drawPane(d, wx, wy, ww, wh, cfg.glass, rnd, cfg.frame, 2.2, 0, 1);
  const railY = ry + rh * 0.56;
  d.fillStyle = 'rgba(0,0,0,0.28)';
  d.fillRect(rx, railY - 2.5, rw, 3);
  const rg = d.createLinearGradient(0, railY, 0, ry + rh);
  rg.addColorStop(0, 'rgba(164,206,222,0.66)');
  rg.addColorStop(1, 'rgba(82,128,154,0.78)');
  d.fillStyle = rg;
  d.fillRect(rx + 1, railY + 1, rw - 2, ry + rh - railY - 1);
  d.strokeStyle = 'rgba(242,246,246,0.5)';
  d.lineWidth = 1;
  for (let i = 1; i < 6; i++) {
    const xx = rx + (rw * i) / 6;
    d.beginPath();
    d.moveTo(xx, railY + 1);
    d.lineTo(xx, ry + rh);
    d.stroke();
  }
  d.fillStyle = cfg.slab || '#ece5d7';
  d.fillRect(x0 + 9, ry + rh, 110, 9);
  d.fillStyle = 'rgba(0,0,0,0.24)';
  d.fillRect(x0 + 9, ry + rh + 9, 110, 3.5);
  if (rnd() < 0.55) {
    const ax = rx + rw - 22, ay = ry + rh - 18;
    d.fillStyle = '#d8d6cf';
    d.fillRect(ax, ay, 19, 13);
    d.fillStyle = '#8f918f';
    d.fillRect(ax + 3, ay + 3, 13, 2);
    d.fillRect(ax + 3, ay + 7, 13, 2);
  }
  if (rnd() < 0.22) {
    // hanging laundry
    d.fillStyle = ['#e9e2d6', '#c9584b', '#6a90b4', '#e3c064'][Math.floor(rnd() * 4)];
    d.fillRect(rx + 12 + rnd() * 40, railY + 4, 9, 20 + rnd() * 14);
  }
  if (lit) {
    emitPane(em, dx + 1, dy + 1, dw - 2, dh - 2, cool, 0.72 + 0.28 * rnd(), rnd);
    if (rnd() < 0.72) emitPane(em, wx + 1, wy + 1, ww - 2, wh - 2, cool, 0.55 + 0.35 * rnd(), rnd);
    em.fillStyle = 'rgba(0,0,0,0.5)';
    for (let i = 0; i <= 6; i++) {
      const xx = rx + (rw * i) / 6;
      em.fillRect(xx - 1, railY + 1, 2, ry + rh - railY - 1);
    }
    em.fillStyle = 'rgba(0,0,0,0.32)';
    em.fillRect(rx, railY, rw, ry + rh - railY);
  }
}

function layoutStrip(d, em, x0, y0, rnd, lit, cool, cfg) {
  const top = cfg.stripTop ?? 38, sh = cfg.stripH ?? 48, pad = cfg.stripPad ?? 9;
  if (cfg.band) {
    d.fillStyle = cfg.band;
    d.fillRect(x0, y0 + 104, 128, 24);
    d.fillStyle = 'rgba(0,0,0,0.12)';
    d.fillRect(x0, y0 + 102, 128, 2);
  }
  d.fillStyle = 'rgba(0,0,0,0.09)';
  d.fillRect(x0, y0, 2, 128);
  d.fillStyle = 'rgba(255,255,255,0.3)';
  d.fillRect(x0 + 2, y0, 1.5, 128);
  if (cfg.cornice) {
    d.fillStyle = cfg.cornice;
    d.fillRect(x0, y0, 128, 5);
  }
  const wx = x0 + pad, ww = 128 - pad * 2, wy = y0 + top;
  d.fillStyle = cfg.frame;
  d.fillRect(wx - 2.5, wy - 2.5, ww + 5, sh + 5);
  drawPane(d, wx, wy, ww, sh, cfg.glass, rnd, cfg.frame, 3, 3, 0);
  d.fillStyle = 'rgba(0,0,0,0.2)';
  d.fillRect(wx - 2.5, wy + sh + 2.5, ww + 5, 3.5);
  d.fillStyle = 'rgba(255,255,255,0.22)';
  d.fillRect(wx - 2.5, wy + sh + 6, ww + 5, 1.5);
  if (lit) {
    const n = 4;
    for (let i = 0; i < n; i++) {
      if (rnd() < 0.7) emitPane(em, wx + (ww * i) / n + 1.5, wy + 1.5, ww / n - 3, sh - 3, cool, 0.6 + 0.4 * rnd(), rnd);
    }
  }
}

function layoutTall(d, em, x0, y0, rnd, lit, cool, cfg) {
  // subtle vertical louver grooves
  for (let x = 6; x < 128; x += 14) {
    d.fillStyle = 'rgba(0,0,0,0.055)';
    d.fillRect(x0 + x, y0, 2, 128);
    d.fillStyle = 'rgba(255,255,255,0.35)';
    d.fillRect(x0 + x + 2, y0, 1.5, 128);
  }
  d.fillStyle = 'rgba(0,0,0,0.14)';
  d.fillRect(x0, y0, 128, 3);
  d.fillStyle = 'rgba(0,0,0,0.1)';
  d.fillRect(x0, y0 + 121, 128, 7);
  const wx = x0 + 49, ww = 36, wy = y0 + 16, wh = 94;
  d.fillStyle = '#9da7ad';
  d.fillRect(wx - 3.5, wy - 3.5, ww + 7, wh + 7);
  drawPane(d, wx, wy, ww, wh, cfg.glass, rnd, cfg.frame, 2.6, 1, 3);
  d.fillStyle = 'rgba(0,0,0,0.2)';
  d.fillRect(wx - 4, wy + wh + 3, ww + 8, 3);
  if (rnd() < 0.6) {
    d.fillStyle = 'rgba(255,255,255,0.5)';
    d.fillRect(x0 + 30, y0 + 8, 10, 4);
  }
  if (lit) {
    for (let i = 0; i < 2; i++) {
      emitPane(em, wx + 1.5 + i * 15, wy + 1.5, 15, wh - 3, cool, 0.7 + 0.3 * rnd(), rnd);
    }
  }
}

function layoutCurtain(d, em, x0, y0, rnd, lit, cool, cfg) {
  if (cfg.stonePier) {
    d.fillStyle = cfg.stonePier;
    d.fillRect(x0, y0, 9, 128);
    d.fillRect(x0 + 119, y0, 9, 128);
    d.fillStyle = 'rgba(0,0,0,0.12)';
    d.fillRect(x0 + 9, y0, 2, 128);
    d.fillRect(x0 + 117, y0, 2, 128);
  }
  if (cfg.band) {
    d.fillStyle = cfg.band;
    d.fillRect(x0, y0 + 110, 128, 18);
    d.fillStyle = 'rgba(0,0,0,0.12)';
    d.fillRect(x0, y0 + 108, 128, 2);
  }
  if (cfg.cornice) {
    d.fillStyle = cfg.cornice;
    d.fillRect(x0, y0, 128, 6);
  }
  const px = cfg.padX ?? 9, py = cfg.padY ?? 16, ph = cfg.glassH ?? 82;
  const gx = x0 + px, gw = 128 - px * 2, gy = y0 + py, gh = ph;
  d.fillStyle = cfg.frame;
  d.fillRect(gx - 2.5, gy - 2.5, gw + 5, gh + 5);
  const cols = cfg.cols ?? 3, rows = cfg.rows ?? 2;
  const gap = cfg.gap ?? 3.2;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cw = (gw - gap * (cols - 1)) / cols, chh = (gh - gap * (rows - 1)) / rows;
      const cx = gx + c * (cw + gap), cy = gy + r * (chh + gap);
      const gl = [cfg.glass[0], cfg.glass[1], cfg.glass[2]];
      drawGlass(d, cx, cy, cw, chh, gl, rnd);
      if (cfg.innerMullion) {
        d.strokeStyle = cfg.frame;
        d.lineWidth = 1.6;
        d.strokeRect(cx + 0.5, cy + 0.5, cw - 1, chh - 1);
        d.beginPath();
        d.moveTo(cx + cw * 0.5, cy);
        d.lineTo(cx + cw * 0.5, cy + chh);
        d.stroke();
      }
      if (lit && rnd() < (cfg.paneLit ?? 0.7)) {
        emitPane(em, cx + 1, cy + 1, cw - 2, chh - 2, cool, 0.62 + 0.38 * rnd(), rnd);
      }
    }
  }
  d.fillStyle = 'rgba(0,0,0,0.22)';
  d.fillRect(gx - 2.5, gy + gh + 2.5, gw + 5, 3.5);
}

function layoutIndustrial(d, em, x0, y0, rnd, lit, cool, cfg) {
  // standing seam metal panels
  for (let x = 0; x < 128; x += 16) {
    d.fillStyle = 'rgba(0,0,0,0.09)';
    d.fillRect(x0 + x, y0, 1.6, 128);
    d.fillStyle = 'rgba(255,255,255,0.28)';
    d.fillRect(x0 + x + 1.6, y0, 1.4, 128);
  }
  d.fillStyle = cfg.stripe || '#b04532';
  d.fillRect(x0, y0 + 102, 128, 10);
  d.fillStyle = 'rgba(0,0,0,0.15)';
  d.fillRect(x0, y0 + 100, 128, 2);
  const wx = x0 + 10, wy = y0 + 20, ww = 64, wh = 34;
  d.fillStyle = '#69737a';
  d.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
  drawPane(d, wx, wy, ww, wh, cfg.glass, rnd, '#7c878e', 2.4, 3, 0);
  const lx = x0 + 84, ly = y0 + 22, lw = 32, lh = 28;
  d.fillStyle = '#6f777c';
  d.fillRect(lx, ly, lw, lh);
  d.fillStyle = '#aab2b6';
  for (let i = 2; i < lh - 2; i += 4) d.fillRect(lx + 2, ly + i, lw - 4, 1.5);
  // roller door
  d.fillStyle = '#8f989c';
  d.fillRect(x0 + 14, y0 + 66, 58, 62);
  d.fillStyle = 'rgba(0,0,0,0.16)';
  for (let i = 4; i < 60; i += 7) d.fillRect(x0 + 16, y0 + 66 + i, 54, 2);
  d.fillStyle = '#626b70';
  d.fillRect(x0 + 82, y0 + 70, 34, 22);
  d.fillStyle = '#b9c0c4';
  for (let i = 3; i < 20; i += 4) d.fillRect(x0 + 84, y0 + 70 + i, 30, 1.5);
  if (lit) {
    for (let i = 0; i < 4; i++) {
      if (rnd() < 0.5) emitPane(em, wx + i * 16 + 1.5, wy + 1.5, 13, wh - 3, cool, 0.55 + 0.4 * rnd(), rnd);
    }
    if (rnd() < 0.35) {
      em.fillStyle = 'rgba(255,225,170,0.65)';
      em.fillRect(x0 + 22, y0 + 96, 42, 6);
    }
  }
}

const LAYOUTS = {
  punched: layoutPunched,
  balcony: layoutBalcony,
  strip: layoutStrip,
  tall: layoutTall,
  curtain: layoutCurtain,
  industrial: layoutIndustrial,
};

// ---------------------------------------------------------------------------
// Facade style table
// ---------------------------------------------------------------------------
const GLASS_BLUE = ['#b3d0e0', '#527d98', '#22394c'];
const GLASS_DEEP = ['#a5c9de', '#3f7498', '#173450'];
const GLASS_WARM = ['#c7d6da', '#5c7e8c', '#2a3e4b'];

export const STYLE_CFG = {
  generic: {
    floorH: 3.6, bayW: 3.7, wall: '#d8cebb', trim: '#b3a68e', roof: '#747671', layout: 'punched',
    win: { x: 34, y: 29, w: 60, h: 62 }, frame: '#54534e', glass: GLASS_BLUE, surround: '#c6bba4',
    lit: 0.36, cool: 0.2, em: 2.1,
  },
  faculty: {
    floorH: 3.8, bayW: 3.8, wall: '#a8523b', trim: '#e1d2b7', roof: '#8c503d', layout: 'punched',
    win: { x: 32, y: 25, w: 64, h: 64 }, frame: '#e3d7c0', glass: GLASS_WARM, surround: '#e3d7c0',
    band: '#e1d2b7', cornice: '#e6d9c1', lit: 0.38, cool: 0.15, em: 2.15, bricks: true, ac: true,
  },
  residential: {
    floorH: 3.1, bayW: 3.4, wall: '#c9c1b2', trim: '#a39a8a', roof: '#7a7a76', layout: 'balcony',
    frame: '#5b5c5c', glass: GLASS_BLUE, slab: '#d9d2c3', lit: 0.3, cool: 0.15, em: 1.9,
  },
  tower: {
    floorH: 3.15, bayW: 3.5, wall: '#a8a59e', trim: '#7c7a75', roof: '#6e7173', layout: 'curtain',
    frame: '#5e666c', glass: ['#b2cadd', '#59809c', '#233e55'], padX: 4, padY: 6, glassH: 106, cols: 2, rows: 3,
    gap: 3, band: '#8d8b85', paneLit: 0.62, lit: 0.42, cool: 0.45, em: 1.9,
  },
  dorm: {
    floorH: 3.4, bayW: 3.7, wall: '#efe6d3', trim: '#c96b4c', roof: '#7c7b76', layout: 'balcony',
    pier: '#c96b4c', frame: '#5c5f61', glass: GLASS_BLUE, slab: '#f4efe4', band: '#e2d6c0',
    lit: 0.34, cool: 0.1, em: 2.15,
  },
  dorm2: {
    floorH: 3.3, bayW: 3.6, wall: '#cd7d55', trim: '#f0e5d0', roof: '#8a4c39', layout: 'balcony',
    frame: '#5e6062', glass: GLASS_WARM, slab: '#f2eadc', band: '#f0e5d0', pier: '#eee3ce',
    lit: 0.34, cool: 0.1, em: 2.1,
  },
  canteen: {
    floorH: 4.6, bayW: 4.3, wall: '#bc6147', trim: '#e8d9bf', roof: '#8a4e3c', layout: 'curtain',
    frame: '#5c5f60', glass: ['#b5d0de', '#567a90', '#233848'], stonePier: '#e4d5bb', padX: 12, padY: 14, glassH: 86,
    cols: 3, rows: 2, band: '#e4d5bb', innerMullion: true, paneLit: 0.72, lit: 0.58, cool: 0.15, em: 2.3,
  },
  humanities: {
    floorH: 4.0, bayW: 3.8, wall: '#a94b36', trim: '#e4d7bf', roof: '#8b4a38', layout: 'punched',
    win: { x: 37, y: 18, w: 54, h: 84 }, frame: '#e4d8c1', glass: GLASS_BLUE, surround: '#e4d8c1',
    pilaster: '#e2d5bd', band: '#e2d5bd', cornice: '#e7dcc7', mx: 1, my: 3, bricks: true,
    lit: 0.36, cool: 0.2, em: 2.15,
  },
  law: {
    floorH: 4.0, bayW: 3.8, wall: '#ae543c', trim: '#e7dcc6', roof: '#824737', layout: 'punched',
    win: { x: 36, y: 22, w: 56, h: 78 }, frame: '#ebe0ca', glass: GLASS_WARM, surround: '#e7dcc6',
    pilaster: '#e7dcc6', band: '#e7dcc6', cornice: '#eee3cf', mx: 2, my: 2, bricks: true,
    lit: 0.38, cool: 0.22, em: 2.15,
  },
  foreign: {
    floorH: 4.0, bayW: 3.7, wall: '#a84c38', trim: '#ebe2d0', roof: '#884a39', layout: 'punched',
    win: { x: 41, y: 22, w: 46, h: 78 }, frame: '#eee6d5', glass: GLASS_BLUE, surround: '#ece3d1',
    pilaster: '#e9dfcc', band: '#e9dfcc', cornice: '#efe6d4', mx: 1, my: 2, bricks: true,
    lit: 0.36, cool: 0.3, em: 2.1,
  },
  arch: {
    floorH: 4.0, bayW: 4.0, wall: '#c9c4b9', trim: '#a94c37', roof: '#777773', layout: 'curtain',
    frame: '#c9c4b8', glass: ['#a9c7d7', '#4f7a93', '#20394d'], padX: 11, padY: 14, glassH: 86,
    cols: 3, rows: 2, band: '#a94c37', gap: 3.5, paneLit: 0.68, lit: 0.42, cool: 0.35, em: 2.1, bricks: false,
  },
  art: {
    floorH: 4.2, bayW: 4.4, wall: '#e2d6c0', trim: '#a94b38', roof: '#8b5f4c', layout: 'curtain',
    frame: '#4d5052', glass: ['#b5cfdd', '#58798f', '#263c4d'], padX: 12, padY: 15, glassH: 88,
    cols: 2, rows: 2, gap: 4, innerMullion: true, cornice: '#a94b38', paneLit: 0.72, lit: 0.48, cool: 0.28, em: 2.25,
  },
  complex: {
    floorH: 4.2, bayW: 4.1, wall: '#d6b88f', trim: '#b56446', roof: '#7c7a75', layout: 'curtain',
    frame: '#565b5d', glass: ['#b1cddd', '#4f7088', '#22394c'], padX: 10, padY: 15, glassH: 88,
    cols: 3, rows: 2, gap: 3.4, stonePier: '#d8ba92', band: '#b56446', paneLit: 0.68, lit: 0.5, cool: 0.35, em: 2.2,
  },
  admin: {
    floorH: 4.1, bayW: 3.8, wall: '#b35a40', trim: '#e6d8c0', roof: '#7d4a3b', layout: 'punched',
    win: { x: 37, y: 22, w: 54, h: 76 }, frame: '#eadfc9', glass: GLASS_WARM, surround: '#e8dbc4',
    pilaster: '#e6d8c0', band: '#e6d8c0', cornice: '#eee2ce', mx: 1, my: 2, bricks: true,
    lit: 0.42, cool: 0.25, em: 2.2,
  },
  laboratory: {
    floorH: 4.4, bayW: 4.2, wall: '#dfdcd4', trim: '#b9b7b1', roof: '#6e7270', layout: 'strip',
    frame: '#f0eee8', glass: ['#a6cbdc', '#4b7d98', '#203c50'], stripTop: 38, stripH: 48,
    band: '#c5c3bc', cornice: '#efede7', lit: 0.4, cool: 0.45, em: 2.1,
  },
  lab2: {
    floorH: 4.2, bayW: 4.1, wall: '#e7e3da', trim: '#bcbab4', roof: '#6c7370', layout: 'strip',
    frame: '#f4f2ec', glass: ['#a8cddf', '#457b9c', '#1c3c56'], stripTop: 36, stripH: 50,
    band: '#c9c7c0', cornice: '#f2f0ea', lit: 0.4, cool: 0.5, em: 2.15,
  },
  teach1: {
    floorH: 4.35, bayW: 3.3, wall: '#eae9e4', trim: '#f4f3ef', roof: '#b8bcba', layout: 'tall',
    frame: '#9ca7ad', glass: ['#b6d2e2', '#507b96', '#1f3b4f'], lit: 0.34, cool: 0.55, em: 2.1,
  },
  gym: {
    floorH: 4.6, bayW: 4.6, wall: '#d7d0c1', trim: '#aaa290', roof: '#8d9499', layout: 'strip',
    frame: '#6c757b', glass: ['#a9c9da', '#4d7994', '#213b4f'], stripTop: 42, stripH: 48,
    band: '#bab2a2', cornice: '#e2dccf', lit: 0.3, cool: 0.45, em: 2.0,
  },
  hospital: {
    floorH: 3.7, bayW: 3.8, wall: '#eceae4', trim: '#cf6049', roof: '#c6c4be', layout: 'strip',
    frame: '#d6d4ce', glass: ['#b0cddc', '#587b92', '#273f51'], stripTop: 34, stripH: 42,
    band: '#d2614a', cornice: '#f4f2ee', lit: 0.42, cool: 0.55, em: 2.15,
  },
  industrial: {
    floorH: 4.5, bayW: 4.8, wall: '#c4c9cc', trim: '#a94432', roof: '#737a7d', layout: 'industrial',
    frame: '#7c878e', glass: ['#a8c6d6', '#517590', '#22384b'], stripe: '#b04532', lit: 0.28, cool: 0.45, em: 1.95,
  },
  lowrise: {
    floorH: 3.6, bayW: 3.8, wall: '#d2cabb', trim: '#a8a08f', roof: '#75756f', layout: 'punched',
    win: { x: 38, y: 32, w: 52, h: 56 }, frame: '#55554f', glass: GLASS_BLUE, surround: '#c2b9a5',
    lit: 0.28, cool: 0.2, em: 2.0,
  },
  modern: {
    floorH: 4.0, bayW: 4.0, wall: '#cbbda5', trim: '#9a8d78', roof: '#68727a', layout: 'curtain',
    frame: '#565e64', glass: ['#abd0e8', '#3f77a4', '#173553'], padX: 7, padY: 12, glassH: 96,
    cols: 2, rows: 3, gap: 3, stonePier: '#cdbfa7', band: '#a49883', paneLit: 0.72, lit: 0.52, cool: 0.55, em: 2.2,
  },
  redbrick: {
    floorH: 4.0, bayW: 3.8, wall: '#9f4535', trim: '#e2d3b9', roof: '#7c4638', layout: 'punched',
    win: { x: 35, y: 24, w: 58, h: 68 }, frame: '#e2d3b9', glass: GLASS_BLUE, surround: '#e2d3b9',
    band: '#e2d3b9', cornice: '#e6d8bf', mx: 1, my: 2, bricks: true, lit: 0.38, cool: 0.25, em: 2.1,
  },
};

function paintFacadeTile(style) {
  const cfg = STYLE_CFG[style] || STYLE_CFG.generic;
  const W = 512, H = 256;
  const c = mkCanvas(W, H), e = mkCanvas(W, H);
  const d = c.getContext('2d'), em = e.getContext('2d');
  const rnd0 = mulberry32(hashStr(style) ^ 0x51ed);
  d.fillStyle = cfg.wall;
  d.fillRect(0, 0, W, H);
  if (cfg.bricks) fillBricks(d, W, H, 'rgba(40,18,10,0.18)', 8);
  addWallNoise(d, W, H, rnd0, 0.05);
  // gentle vertical large-scale variation
  const vg = d.createLinearGradient(0, 0, 0, H);
  vg.addColorStop(0, 'rgba(255,255,255,0.04)');
  vg.addColorStop(0.5, 'rgba(0,0,0,0.0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.07)');
  d.fillStyle = vg;
  d.fillRect(0, 0, W, H);
  em.fillStyle = '#000';
  em.fillRect(0, 0, W, H);
  const fn = LAYOUTS[cfg.layout] || layoutPunched;
  const seedBase = hashStr(style);
  for (let f = 0; f < 2; f++) {
    for (let b = 0; b < 4; b++) {
      const rnd = mulberry32((seedBase ^ (b * 7919 + f * 104729 + 17)) >>> 0);
      const lit = rnd() < cfg.lit;
      const cool = rnd() < cfg.cool;
      fn(d, em, b * 128, f * 128, rnd, lit, cool, cfg, b, f);
    }
  }
  return { diffuse: c, emissive: e, cfg };
}

export function getFacade(style) {
  const key = 'facade:' + style;
  if (matCache.has(key)) return matCache.get(key);
  const tile = paintFacadeTile(style);
  const map = canvasTex(tile.diffuse);
  const emissiveMap = canvasTex(tile.emissive);
  const mat = new THREE.MeshStandardMaterial({
    map, emissiveMap, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0,
    roughness: 0.86, metalness: 0.03, envMapIntensity: 0.55,
  });
  mat.name = 'facade-' + style;
  mat.userData.emBase = tile.cfg.em || 2.1;
  const bundle = { mat, map, emissiveMap, cfg: tile.cfg, style };
  matCache.set(key, bundle);
  return bundle;
}

export function facadeMat(style) {
  return getFacade(style).mat;
}

// ---------------------------------------------------------------------------
// Curtain wall (custom landmarks)
// ---------------------------------------------------------------------------
const CURTAIN_DEFS = {
  library: {
    cols: 4, rows: 2, frame: '#d6cdb9', glass: ['#b4d8ea', '#3f7fa6', '#153a58'], lit: 0.46, cool: 0.75,
    insetX: 4, insetY: 5, transom: 0.3, mullion: 2.2, em: 2.2, roughness: 0.22, metalness: 0.35,
  },
  libraryDark: {
    cols: 4, rows: 2, frame: '#cfc5b0', glass: ['#8cb6cb', '#336a8b', '#122e46'], lit: 0.4, cool: 0.8,
    insetX: 4, insetY: 5, transom: 0.34, mullion: 2.4, em: 2.1, roughness: 0.22, metalness: 0.4,
  },
  stairsYellow: {
    cols: 3, rows: 2, frame: '#dcae37', glass: ['#ffe6a6', '#e8b54a', '#a47422'], lit: 0.8, cool: 0.0,
    insetX: 4, insetY: 5, transom: 0.32, mullion: 2.4, em: 2.0, roughness: 0.35, metalness: 0.2, frameDark: '#ad8222',
  },
  glass: {
    cols: 4, rows: 2, frame: '#48545c', glass: ['#abd0e4', '#3f7397', '#17334f'], lit: 0.5, cool: 0.6,
    insetX: 3, insetY: 4, transom: 0.3, mullion: 2.0, em: 2.15, roughness: 0.18, metalness: 0.45,
  },
  admin: {
    cols: 4, rows: 2, frame: '#e2d4bc', glass: ['#b6d0de', '#4c7090', '#1f374f'], lit: 0.5, cool: 0.55,
    insetX: 5, insetY: 5, transom: 0.3, mullion: 2.4, em: 2.2, roughness: 0.25, metalness: 0.3,
  },
};

export function getCurtain(name, overrides = {}) {
  const key = 'curtain:' + name + ':' + JSON.stringify(overrides);
  if (matCache.has(key)) return matCache.get(key);
  const cfg = Object.assign({}, CURTAIN_DEFS[name] || CURTAIN_DEFS.glass, overrides);
  const W = 512, H = 256;
  const c = mkCanvas(W, H), e = mkCanvas(W, H);
  const d = c.getContext('2d'), em = e.getContext('2d');
  d.fillStyle = cfg.frameDark || cfg.frame;
  d.fillRect(0, 0, W, H);
  if (!cfg.frameDark) {
    // subtle bevel highlight on frame
    d.fillStyle = 'rgba(255,255,255,0.22)';
    d.fillRect(0, 0, W, 2);
  }
  em.fillStyle = '#000';
  em.fillRect(0, 0, W, H);
  const cols = cfg.cols, rows = cfg.rows;
  const cw = W / cols, ch = H / rows;
  const rnd0 = mulberry32(hashStr('curtain' + name));
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const rnd = mulberry32((hashStr('c' + name) ^ (r * 313 + col * 991)) >>> 0);
      const x = col * cw + cfg.insetX, y = r * ch + cfg.insetY, w = cw - cfg.insetX * 2, hh = ch - cfg.insetY * 2;
      // main pane
      drawGlass(d, x, y, w, hh, cfg.glass, rnd);
      // transom & mullions
      d.strokeStyle = cfg.frameDark || cfg.frame;
      d.lineWidth = cfg.mullion;
      const ty = y + hh * cfg.transom;
      d.beginPath();
      d.moveTo(x, ty);
      d.lineTo(x + w, ty);
      d.stroke();
      d.beginPath();
      d.moveTo(x + w * 0.5, y);
      d.lineTo(x + w * 0.5, y + hh);
      d.stroke();
      // inner bevel highlight
      d.fillStyle = 'rgba(255,255,255,0.2)';
      d.fillRect(x, ty + cfg.mullion / 2, w, 1.2);
      // lit panes
      const lit = rnd() < cfg.lit;
      if (lit) {
        const cool = rnd() < cfg.cool;
        const upper = rnd() < 0.6;
        const strength = 0.6 + 0.4 * rnd();
        if (upper) emitPane(em, x + 1, y + 1, w * 0.5 - 2, hh * cfg.transom - cfg.mullion / 2, cool, strength, rnd);
        if (rnd() < 0.8) emitPane(em, x + w * 0.5 + 1, y + 1, w * 0.5 - 2, hh * cfg.transom - cfg.mullion / 2, cool, 0.55 + 0.4 * rnd(), rnd);
        if (rnd() < 0.78) emitPane(em, x + 1, ty + cfg.mullion / 2, w * 0.5 - 2, hh * (1 - cfg.transom) - cfg.mullion / 2, cool, 0.6 + 0.4 * rnd(), rnd);
        if (rnd() < 0.72) emitPane(em, x + w * 0.5 + 1, ty + cfg.mullion / 2, w * 0.5 - 2, hh * (1 - cfg.transom) - cfg.mullion / 2, cool, 0.55 + 0.4 * rnd(), rnd);
      }
    }
  }
  // fine frame grid
  d.strokeStyle = cfg.frameDark || cfg.frame;
  d.lineWidth = 1.2;
  for (let col = 1; col < cols; col++) {
    d.beginPath();
    d.moveTo(col * cw, 0);
    d.lineTo(col * cw, H);
    d.stroke();
  }
  for (let r = 1; r < rows; r++) {
    d.beginPath();
    d.moveTo(0, r * ch);
    d.lineTo(W, r * ch);
    d.stroke();
  }
  const map = canvasTex(c);
  const emissiveMap = canvasTex(e);
  const mat = new THREE.MeshStandardMaterial({
    map, emissiveMap, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0,
    roughness: cfg.roughness, metalness: cfg.metalness, envMapIntensity: 1.0,
  });
  mat.name = 'curtain-' + name;
  mat.userData.emBase = cfg.em || 2.1;
  const bundle = { mat, map, emissiveMap, cfg };
  matCache.set(key, bundle);
  return bundle;
}

// ---------------------------------------------------------------------------
// Ground / roof / stone materials
// ---------------------------------------------------------------------------
function noiseTile(base, palette, seed, opts = {}) {
  const S = opts.size || 512;
  const c = mkCanvas(S, S);
  const d = c.getContext('2d');
  const rnd = mulberry32(seed);
  d.fillStyle = base;
  d.fillRect(0, 0, S, S);
  const n = opts.blobs ?? 160;
  for (let i = 0; i < n; i++) {
    const col = palette[Math.floor(rnd() * palette.length)];
    const x = rnd() * S, y = rnd() * S, r = (opts.blobMin ?? 18) + rnd() * (opts.blobMax ?? 70);
    const a = (opts.alpha ?? 0.1) * (0.4 + rnd() * 0.8);
    d.globalAlpha = a;
    d.fillStyle = col;
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        if (x + ox + r < 0 || x + ox - r > S || y + oy + r < 0 || y + oy - r > S) continue;
        d.beginPath();
        d.ellipse(x + ox, y + oy, r, r * (0.5 + rnd() * 0.7), rnd() * 3.14, 0, TAU);
        d.fill();
      }
    }
  }
  d.globalAlpha = 1;
  const m = opts.speck ?? 700;
  for (let i = 0; i < m; i++) {
    d.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.1)';
    d.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2, 1 + rnd() * 2.5);
  }
  if (opts.seams) {
    d.strokeStyle = 'rgba(0,0,0,0.12)';
    d.lineWidth = 1.2;
    const step = opts.seams;
    for (let k = 0; k <= S; k += step) {
      d.beginPath();
      d.moveTo(k + 0.5, 0);
      d.lineTo(k + 0.5, S);
      d.stroke();
      d.beginPath();
      d.moveTo(0, k + 0.5);
      d.lineTo(S, k + 0.5);
      d.stroke();
    }
  }
  return c;
}

const groundCfg = {
  base: { base: '#78866b', palette: ['#6c7b61', '#829073', '#8b957e', '#65755c', '#939a82'], tile: 26, alpha: 0.2, blobs: 150, speck: 500 },
  campus: { base: '#6f9856', palette: ['#64904d', '#79a35d', '#5c8748', '#86ad68', '#709b5c'], tile: 22, alpha: 0.24, blobs: 190, speck: 600 },
  forest: { base: '#4f6c43', palette: ['#46613c', '#587648', '#3f5a37', '#607d4e'], tile: 17, alpha: 0.26, blobs: 170, speck: 650 },
  park: { base: '#6c9959', palette: ['#628e50', '#75a261', '#5b854b', '#82aa6c'], tile: 19, alpha: 0.24, blobs: 160, speck: 500 },
  bank: { base: '#5c625f', palette: ['#505653', '#696e6a', '#474d4b', '#747975'], tile: 7, alpha: 0.3, blobs: 140, speck: 900, seams: 64 },
  concrete: { base: '#a8a69f', palette: ['#9d9b94', '#b2b0a9', '#96948d'], tile: 9, alpha: 0.18, blobs: 80 },
};

export function getGroundMat(kind) {
  const key = 'ground:' + kind;
  if (matCache.has(key)) return matCache.get(key);
  const cfg = groundCfg[kind] || groundCfg.campus;
  const c = noiseTile(cfg.base, cfg.palette, hashStr('ground' + kind) + 7, cfg);
  const map = canvasTex(c);
  map.repeat.set(1 / cfg.tile, 1 / cfg.tile);
  const mat = new THREE.MeshStandardMaterial({
    map, roughness: 0.98, metalness: 0.0, envMapIntensity: 0.2,
  });
  mat.name = 'ground-' + kind;
  matCache.set(key, mat);
  return mat;
}

export function getRoofMat(kind = 'flat') {
  const key = 'roof:' + kind;
  if (matCache.has(key)) return matCache.get(key);
  let c;
  if (kind === 'tile') {
    c = noiseTile('#9a513b', ['#a85a42', '#8c4733', '#b3654a', '#81402e'], 91, { tile: 1, blobs: 50, alpha: 0.3, speck: 200 });
    const d = c.getContext('2d');
    for (let y = 0; y < 512; y += 16) {
      d.fillStyle = 'rgba(0,0,0,0.24)';
      d.fillRect(0, y, 512, 2);
      d.fillStyle = 'rgba(255,255,255,0.10)';
      d.fillRect(0, y + 2, 512, 2);
      for (let x = (y / 16) % 2 ? 0 : 12; x < 512; x += 24) {
        d.fillStyle = 'rgba(0,0,0,0.14)';
        d.fillRect(x, y, 1.6, 16);
      }
    }
  } else if (kind === 'metal') {
    c = noiseTile('#b6bcc0', ['#aab0b4', '#c2c7ca', '#9fa6aa'], 55, { tile: 1, blobs: 40, alpha: 0.25, speck: 200 });
    const d = c.getContext('2d');
    for (let x = 0; x < 512; x += 42) {
      d.fillStyle = 'rgba(0,0,0,0.16)';
      d.fillRect(x, 0, 2, 512);
      d.fillStyle = 'rgba(255,255,255,0.25)';
      d.fillRect(x + 2, 0, 2, 512);
    }
  } else {
    c = noiseTile('#8b8e88', ['#81847e', '#94978f', '#7a7d77', '#9b9d96'], 33, { tile: 1, blobs: 75, alpha: 0.22, speck: 500, seams: 128 });
  }
  const map = canvasTex(c);
  map.repeat.set(1 / 8, 1 / 8);
  const mat = new THREE.MeshStandardMaterial({
    map, roughness: kind === 'metal' ? 0.42 : 0.9, metalness: kind === 'metal' ? 0.45 : 0.02, envMapIntensity: 0.5,
  });
  mat.name = 'roof-' + kind;
  matCache.set(key, mat);
  return mat;
}

// ---------------------------------------------------------------------------
// Plaza textures
// ---------------------------------------------------------------------------
export function qingchunTexture() {
  const key = 'tex:qingchun';
  if (texCache.has(key)) return texCache.get(key);
  const S = 1024;
  const c = mkCanvas(S, S);
  const d = c.getContext('2d');
  const rnd = mulberry32(4441);
  d.fillStyle = '#d9cfbb';
  d.fillRect(0, 0, S, S);
  // stone tile grid
  const tile = 34;
  for (let y = 0; y < S; y += tile) {
    for (let x = 0; x < S; x += tile) {
      const v = rnd();
      d.fillStyle = v < 0.33 ? 'rgba(120,104,82,0.10)' : v < 0.66 ? 'rgba(255,250,238,0.12)' : 'rgba(110,96,78,0.05)';
      d.fillRect(x + 1, y + 1, tile - 2, tile - 2);
      d.strokeStyle = 'rgba(90,78,60,0.20)';
      d.lineWidth = 1;
      d.strokeRect(x + 0.5, y + 0.5, tile, tile);
    }
  }
  // warm accent bands
  const cx = S / 2, cy = S / 2;
  d.save();
  d.translate(cx, cy);
  // radial wedges (subtle tone alternation)
  const nWedges = 16;
  for (let i = 0; i < nWedges; i++) {
    if (i % 2) continue;
    d.beginPath();
    d.moveTo(0, 0);
    d.arc(0, 0, 480, (i / nWedges) * TAU, ((i + 1) / nWedges) * TAU);
    d.closePath();
    d.fillStyle = 'rgba(176,148,106,0.10)';
    d.fill();
  }
  // concentric rings
  const rings = [470, 388, 300, 228, 160, 96];
  rings.forEach((r, i) => {
    d.beginPath();
    d.arc(0, 0, r, 0, TAU);
    d.strokeStyle = i % 2 ? 'rgba(128,104,72,0.55)' : 'rgba(250,244,232,0.85)';
    d.lineWidth = i === 0 ? 8 : 5;
    d.stroke();
  });
  // stone band fills between rings
  d.beginPath();
  d.arc(0, 0, 470, 0, TAU);
  d.arc(0, 0, 388, 0, TAU, true);
  d.fillStyle = 'rgba(146,120,86,0.20)';
  d.fill('evenodd');
  d.beginPath();
  d.arc(0, 0, 228, 0, TAU);
  d.arc(0, 0, 160, 0, TAU, true);
  d.fillStyle = 'rgba(255,248,236,0.30)';
  d.fill('evenodd');
  // radial spokes
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    d.strokeStyle = 'rgba(128,104,72,0.42)';
    d.lineWidth = i % 4 === 0 ? 5 : 2;
    d.beginPath();
    d.moveTo(Math.cos(a) * 96, Math.sin(a) * 96);
    d.lineTo(Math.cos(a) * 470, Math.sin(a) * 470);
    d.stroke();
  }
  // central compass star
  d.fillStyle = '#b59864';
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const r = i % 2 ? 48 : 92;
    d.beginPath();
    d.moveTo(Math.cos(a - 0.1) * 30, Math.sin(a - 0.1) * 30);
    d.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    d.lineTo(Math.cos(a + 0.1) * 30, Math.sin(a + 0.1) * 30);
    d.closePath();
    d.fill();
  }
  d.beginPath();
  d.arc(0, 0, 34, 0, TAU);
  d.fillStyle = '#7a6749';
  d.fill();
  d.beginPath();
  d.arc(0, 0, 22, 0, TAU);
  d.fillStyle = '#c8ad7a';
  d.fill();
  d.restore();
  // erosion / dirt
  for (let i = 0; i < 900; i++) {
    d.fillStyle = rnd() < 0.5 ? 'rgba(60,50,36,0.05)' : 'rgba(255,252,244,0.06)';
    d.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 26, 1 + rnd() * 4);
  }
  const t = canvasTex(c, { repeat: false, clamp: true });
  texCache.set(key, t);
  return t;
}

export function knowledgeTexture() {
  const key = 'tex:knowledge';
  if (texCache.has(key)) return texCache.get(key);
  const S = 1024;
  const c = mkCanvas(S, S);
  const d = c.getContext('2d');
  const rnd = mulberry32(8801);
  // lawn base
  d.fillStyle = '#6f9a57';
  d.fillRect(0, 0, S, S);
  for (let i = 0; i < 1100; i++) {
    d.fillStyle = rnd() < 0.5 ? 'rgba(50,84,40,0.10)' : 'rgba(156,188,110,0.10)';
    d.beginPath();
    d.arc(rnd() * S, rnd() * S, 6 + rnd() * 28, 0, TAU);
    d.fill();
  }
  const cx = S / 2, cy = S / 2;
  d.save();
  d.translate(cx, cy);
  // outer paved promenade border
  d.strokeStyle = '#d7cbb4';
  d.lineWidth = 42;
  d.strokeRect(-S / 2 + 20, -S / 2 + 20, S - 40, S - 40);
  d.strokeStyle = 'rgba(90,76,58,0.4)';
  d.lineWidth = 3;
  d.strokeRect(-S / 2 + 41, -S / 2 + 41, S - 82, S - 82);
  // cross-shaped paths
  const pave = '#dcd2be';
  d.fillStyle = pave;
  d.fillRect(-52, -S / 2 + 38, 104, S - 76);
  d.fillRect(-S / 2 + 38, -52, S - 76, 104);
  // diagonal paths
  d.save();
  d.rotate(Math.PI / 4);
  d.fillStyle = 'rgba(220,210,190,0.92)';
  d.fillRect(-24, -S / 2 + 46, 48, S - 92);
  d.fillRect(-S / 2 + 46, -24, S - 92, 48);
  d.restore();
  // central round plaza
  d.beginPath();
  d.arc(0, 0, 126, 0, TAU);
  d.fillStyle = '#d8ccb6';
  d.fill();
  d.lineWidth = 10;
  d.strokeStyle = '#c0aa82';
  d.stroke();
  d.beginPath();
  d.arc(0, 0, 88, 0, TAU);
  d.fillStyle = '#b9a98c';
  d.fill();
  // fountain basin
  d.beginPath();
  d.arc(0, 0, 64, 0, TAU);
  d.fillStyle = '#c9bea8';
  d.fill();
  d.beginPath();
  d.arc(0, 0, 48, 0, TAU);
  const wg = d.createRadialGradient(-10, -12, 4, 0, 0, 50);
  wg.addColorStop(0, '#bfe1e8');
  wg.addColorStop(0.6, '#5e9cb4');
  wg.addColorStop(1, '#2c5d79');
  d.fillStyle = wg;
  d.fill();
  d.strokeStyle = 'rgba(240,250,252,0.55)';
  d.lineWidth = 3;
  for (const rr of [35, 22]) {
    d.beginPath();
    d.arc(0, 0, rr, 0, TAU);
    d.stroke();
  }
  // hedge boxes & flower parterres in four quadrants
  const quad = [
    [-300, -300], [300, -300], [-300, 300], [300, 300],
    [-520, -520], [520, -520], [-520, 520], [520, 520],
  ];
  for (const [qx, qy] of quad) {
    // clipped hedge ring
    const hw = 128, hh = 128;
    d.fillStyle = 'rgba(40,74,42,0.86)';
    d.fillRect(qx - hw, qy - hh, hw * 2, 18);
    d.fillRect(qx - hw, qy + hh - 18, hw * 2, 18);
    d.fillRect(qx - hw, qy - hh, 18, hh * 2);
    d.fillRect(qx + hw - 18, qy - hh, 18, hh * 2);
    // flower bed
    d.fillStyle = 'rgba(96,66,74,0.8)';
    d.fillRect(qx - hw + 26, qy - hh + 26, (hw - 26) * 2, (hh - 26) * 2);
    const flowerCols = ['#d85a70', '#f0c24c', '#e68aa0', '#f4e4c8', '#c44a5e', '#e9a23b'];
    for (let i = 0; i < 240; i++) {
      d.fillStyle = flowerCols[Math.floor(rnd() * flowerCols.length)];
      d.beginPath();
      d.arc(qx + (rnd() * 2 - 1) * (hw - 34), qy + (rnd() * 2 - 1) * (hh - 34), 3 + rnd() * 4, 0, TAU);
      d.fill();
    }
  }
  // small round planters
  for (const [px, py] of [[-190, -190], [190, -190], [-190, 190], [190, 190]]) {
    d.beginPath();
    d.arc(px, py, 26, 0, TAU);
    d.fillStyle = '#d7ccb8';
    d.fill();
    d.beginPath();
    d.arc(px, py, 18, 0, TAU);
    d.fillStyle = '#3e6a3d';
    d.fill();
    d.beginPath();
    d.arc(px, py, 7, 0, TAU);
    d.fillStyle = '#d46a75';
    d.fill();
  }
  d.restore();
  const t = canvasTex(c, { repeat: false, clamp: true });
  texCache.set(key, t);
  return t;
}

export function pavingTexture(kind = 'axis') {
  const key = 'tex:paving:' + kind;
  if (texCache.has(key)) return texCache.get(key);
  const S = 512;
  const c = mkCanvas(S, S);
  const d = c.getContext('2d');
  const rnd = mulberry32(kind === 'axis' ? 7001 : 7023);
  const base = kind === 'axis' ? '#d6cdbb' : '#8f9291';
  d.fillStyle = base;
  d.fillRect(0, 0, S, S);
  const tile = 42;
  for (let y = 0; y < S; y += tile) {
    for (let x = 0; x < S; x += tile) {
      const off = (Math.floor(y / tile) % 2) * (tile / 2);
      d.fillStyle = rnd() < 0.4 ? 'rgba(255,250,240,0.12)' : 'rgba(70,58,42,0.08)';
      d.fillRect(x + off, y, tile, tile);
      d.strokeStyle = kind === 'axis' ? 'rgba(96,82,62,0.25)' : 'rgba(40,44,46,0.25)';
      d.lineWidth = 1.4;
      d.strokeRect(x + off + 0.5, y + 0.5, tile, tile);
    }
  }
  if (kind === 'axis') {
    d.fillStyle = 'rgba(158,126,82,0.55)';
    d.fillRect(0, 210, S, 22);
    d.fillRect(0, 280, S, 22);
    d.fillStyle = 'rgba(158,126,82,0.35)';
    d.fillRect(230, 0, 22, S);
    d.fillRect(260, 0, 22, S);
    for (let i = 0; i < 40; i++) {
      d.fillStyle = 'rgba(60,50,36,0.08)';
      d.fillRect(rnd() * S, rnd() * S, 10 + rnd() * 40, 2 + rnd() * 5);
    }
  }
  const t = canvasTex(c);
  t.repeat.set(kind === 'axis' ? 1 : 0.25, kind === 'axis' ? 1 : 0.25);
  texCache.set(key, t);
  return t;
}

// ---------------------------------------------------------------------------
// Decals: plaques, clocks, clouds, glow, moon
// ---------------------------------------------------------------------------
export function makePlaqueTexture(text, opts = {}) {
  const { w = 512, h = 144, bg = '#1b2723', color = '#e7c37d', font = 'serif', fontScale = 0.62, border = true } = opts;
  const c = mkCanvas(w, h);
  const d = c.getContext('2d');
  if (bg === 'transparent') {
    d.clearRect(0, 0, w, h);
  } else {
    const g = d.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, bg);
    g.addColorStop(1, '#0f1715');
    d.fillStyle = g;
    d.fillRect(0, 0, w, h);
  }
  if (border) {
    d.strokeStyle = color;
    d.globalAlpha = 0.75;
    d.lineWidth = Math.max(3, h * 0.035);
    d.strokeRect(h * 0.06, h * 0.07, w - h * 0.12, h - h * 0.14);
    d.globalAlpha = 1;
  }
  d.fillStyle = color;
  d.textAlign = 'center';
  d.textBaseline = 'middle';
  const fs = Math.floor(h * fontScale);
  d.font = `700 ${fs}px "KaiTi","STKaiti","Kaiti SC","SimSun","Songti SC",serif`;
  d.shadowColor = 'rgba(0,0,0,0.45)';
  d.shadowBlur = 4;
  d.fillText(text, w / 2, h / 2 + fs * 0.04);
  d.shadowBlur = 0;
  return canvasTex(c, { repeat: false, clamp: true });
}

export function makeClockTexture() {
  const key = 'tex:clock';
  if (texCache.has(key)) return texCache.get(key);
  const S = 256;
  const c = mkCanvas(S, S);
  const d = c.getContext('2d');
  d.fillStyle = '#20302e';
  d.fillRect(0, 0, S, S);
  d.beginPath();
  d.arc(S / 2, S / 2, 112, 0, TAU);
  d.fillStyle = '#e9dfc6';
  d.fill();
  d.lineWidth = 12;
  d.strokeStyle = '#b3904f';
  d.stroke();
  d.fillStyle = '#2b2b27';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const r0 = i % 3 === 0 ? 84 : 92;
    d.save();
    d.translate(S / 2, S / 2);
    d.rotate(a);
    d.fillRect(-(i % 3 === 0 ? 5 : 2.5), -r0, i % 3 === 0 ? 10 : 5, i % 3 === 0 ? 28 : 18);
    d.restore();
  }
  // hands at 10:10
  d.strokeStyle = '#1e2624';
  d.lineCap = 'round';
  d.lineWidth = 12;
  d.beginPath();
  d.moveTo(S / 2, S / 2);
  const hAng = ((10 + 10 / 60) / 12) * TAU - Math.PI / 2;
  d.lineTo(S / 2 + Math.cos(hAng) * 54, S / 2 + Math.sin(hAng) * 54);
  d.stroke();
  d.lineWidth = 8;
  d.beginPath();
  d.moveTo(S / 2, S / 2);
  const mAng = (10 / 60) * TAU - Math.PI / 2;
  d.lineTo(S / 2 + Math.cos(mAng) * 80, S / 2 + Math.sin(mAng) * 80);
  d.stroke();
  d.fillStyle = '#b3904f';
  d.beginPath();
  d.arc(S / 2, S / 2, 11, 0, TAU);
  d.fill();
  const t = canvasTex(c, { repeat: false, clamp: true });
  texCache.set(key, t);
  return t;
}

export function glowTexture() {
  const key = 'tex:glow';
  if (texCache.has(key)) return texCache.get(key);
  const S = 128;
  const c = mkCanvas(S, S);
  const d = c.getContext('2d');
  const g = d.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  d.fillStyle = g;
  d.fillRect(0, 0, S, S);
  const t = canvasTex(c, { repeat: false, clamp: true });
  texCache.set(key, t);
  return t;
}

export function cloudTexture(seed = 1) {
  const key = 'tex:cloud:' + seed;
  if (texCache.has(key)) return texCache.get(key);
  const W = 256, H = 128;
  const c = mkCanvas(W, H);
  const d = c.getContext('2d');
  const rnd = mulberry32(seed * 9173 + 55);
  for (let i = 0; i < 22; i++) {
    const cx = 40 + rnd() * (W - 80);
    const cy = 50 + rnd() * 44;
    const r = 18 + rnd() * 34;
    const g = d.createRadialGradient(cx, cy - r * 0.2, 1, cx, cy, r);
    const a = 0.16 + rnd() * 0.22;
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.55, `rgba(255,255,255,${a * 0.55})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    d.fillStyle = g;
    d.beginPath();
    d.ellipse(cx, cy, r * 1.5, r * 0.72, 0, 0, TAU);
    d.fill();
  }
  const t = canvasTex(c, { repeat: false, clamp: true });
  texCache.set(key, t);
  return t;
}

export function moonTexture() {
  const key = 'tex:moon';
  if (texCache.has(key)) return texCache.get(key);
  const S = 256;
  const c = mkCanvas(S, S);
  const d = c.getContext('2d');
  const g = d.createRadialGradient(S / 2, S / 2, 40, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(220,232,255,0.55)');
  g.addColorStop(0.35, 'rgba(180,205,250,0.2)');
  g.addColorStop(1, 'rgba(160,190,255,0)');
  d.fillStyle = g;
  d.fillRect(0, 0, S, S);
  const rnd = mulberry32(101);
  d.beginPath();
  d.arc(S / 2, S / 2, 64, 0, TAU);
  d.fillStyle = '#f4f1e4';
  d.fill();
  d.save();
  d.clip();
  for (let i = 0; i < 14; i++) {
    d.fillStyle = 'rgba(160,166,180,0.25)';
    d.beginPath();
    d.arc(S / 2 + (rnd() - 0.5) * 100, S / 2 + (rnd() - 0.5) * 100, 5 + rnd() * 15, 0, TAU);
    d.fill();
  }
  d.restore();
  const t = canvasTex(c, { repeat: false, clamp: true });
  texCache.set(key, t);
  return t;
}

export function starTexture() {
  const key = 'tex:star';
  if (texCache.has(key)) return texCache.get(key);
  const S = 32;
  const c = mkCanvas(S, S);
  const d = c.getContext('2d');
  const g = d.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  d.fillStyle = g;
  d.fillRect(0, 0, S, S);
  const t = canvasTex(c, { repeat: false, clamp: true });
  texCache.set(key, t);
  return t;
}
