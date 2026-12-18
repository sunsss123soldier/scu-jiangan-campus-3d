import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  TIME_PRESETS, VIEWPOINTS, TOUR, LANDMARKS, GENERIC_INFO, SHORTCUTS,
} from './config.js';
import { buildGround } from './ground.js';
import { buildRoads } from './roads.js';
import { buildBuildings } from './buildings.js';
import { buildSports } from './sports.js';
import { buildLandmarks } from './landmarks.js';
import { buildVegetation } from './vegetation.js';
import { buildLife } from './life.js';
import { Environment } from './environment.js';
import { formatTime, clamp, smoothstep, easeInOutCubic } from './utils.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const stageEl = $('#stage');
const labelsEl = $('#labels');
const infoEl = $('#info');
const tipEl = $('#tip');
const toastEl = $('#toast');
const helpEl = $('#help');
const guideEl = $('#guide');
const welcomeEl = $('#welcome');
const captionEl = $('#caption');
const timePanelEl = $('#timePanel');
const loaderEl = $('#loader');
const loaderBar = $('#loaderBar');
const loaderText = $('#loaderText');
const fatalEl = $('#fatal');

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
  logarithmicDepthBuffer: true,
  stencil: false,
});
let dpr = Math.min(window.devicePixelRatio || 1, 1.6);
renderer.setPixelRatio(dpr);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.7;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.domElement.setAttribute('aria-label', '四川大学江安校区三维场景');
stageEl.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#c9dae2');

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.6, 600000);
const overview = VIEWPOINTS[0];
camera.position.set(-1350, 860, 1480);
camera.lookAt(overview.target[0], 0, overview.target[2]);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(overview.target[0], overview.target[1], overview.target[2]);
controls.enableDamping = true;
controls.dampingFactor = 0.075;
controls.rotateSpeed = 0.55;
controls.zoomSpeed = 0.85;
controls.panSpeed = 0.85;
controls.minDistance = 12;
controls.maxDistance = 2600;
controls.maxPolarAngle = Math.PI * 0.4995;
controls.minPolarAngle = 0.06;
controls.screenSpacePanning = false;
controls.enabled = false;
controls.update();

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight), 0.14, 0.62, 0.8,
);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const state = {
  data: null,
  env: null,
  buildingRes: null,
  landmarkRes: null,
  pickables: [],
  buildingById: new Map(),
  labelNodes: [],
  labelsOn: true,
  photo: false,
  timeOpen: false,
  presetId: 'day',
  timeTween: null,
  timeDesc: null,
  activeView: 'overview',
  activeLandmark: null,
  intro: null,
  fly: null,
  tour: { on: false, paused: false, idx: 0, t: 0 },
  life: null,
  lapse: false,
  welcomed: false,
  ready: false,
  hover: { last: 0, x: 0, y: 0, dirty: false, hit: false },
  uiClock: 0,
  mapClock: 0,
  frames: 0,
};

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();

const KIND_LABEL = {
  teaching: '教学楼', academic: '教学科研', dorm: '学生宿舍', canteen: '食堂',
  gym: '体育场馆', library: '图书馆', admin: '行政办公', laboratory: '实验楼',
  complex: '综合楼', industrial: '实验与产业', service: '配套服务',
  faculty: '教工用房', hospital: '校医院', city: '周边街区', generic: '校园建筑',
};

const LABEL_LANDMARK = {
  lib: 'library', t1: 'teach1', lake: 'lake', bridge: 'longbridge', wh: 'qizhi', wh2: 'waterhall', gjc: 'gjc',
  admin: 'admin', complex: 'complex', lab2: 'lab2', law: 'law', wk: 'wenke',
  arch: 'arch', art: 'art', gym: 'gym', pool: 'natatorium', stadium: 'stadium',
  stadium2: 'stadium2', qc: 'qingchun', kc: 'knowledge', hill: 'hill',
  egate: 'eastgate', sgate: 'southgate', life: 'life', east: 'eastlife',
};

const EXTRA_INFO = {
  swgate: {
    title: '西南门',
    sub: '江安校区西南入口',
    tags: ['校门', '生活区'],
    text: '西南门面向川大路南侧，是西园生活区与校外联系的重要出入口。石柱横梁的现代门式造型与南门一脉相承，出门即是热闹的街区生活。',
  },
  seg: {
    title: '东南门 · 地铁站',
    sub: '江安校区东侧入口',
    tags: ['校门', '地铁', '川大路'],
    text: '东南门紧邻地铁江安站，石柱门楼与地铁标识并置，是乘坐地铁往来的师生最熟悉的校门。门外川大路二段车流不息，门内环形大道通往图书馆与东园。',
  },
};

// ---------------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------------
function progress(pct, text) {
  if (loaderBar) loaderBar.style.width = `${Math.round(pct)}%`;
  if (loaderText && text) loaderText.textContent = text;
}
const tick = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

let toastTimer = 0;
function toast(msg, dur = 2400) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), dur);
}

function showFatal(e) {
  fatalEl.textContent = '场景遇到问题：' + (e && e.message ? e.message : String(e));
  fatalEl.classList.remove('hidden');
  console.error(e);
}
window.addEventListener('error', (e) => { if (!fatalEl || fatalEl.dataset.on) return; fatalEl.dataset.on = '1'; showFatal(e.error || e.message); });
window.addEventListener('unhandledrejection', (e) => { if (!fatalEl || fatalEl.dataset.on) return; fatalEl.dataset.on = '1'; showFatal(e.reason); });

const viewById = new Map(VIEWPOINTS.map((v) => [v.id, v]));

function presetFor(h) {
  let best = null, bd = 1e9;
  for (const p of TIME_PRESETS) {
    const d = Math.abs(p.hours - h);
    if (d < bd) { bd = d; best = p; }
  }
  return bd < 0.4 ? best : null;
}

function activeViewName(id) {
  const v = viewById.get(id);
  return v ? v.name : '自由视角';
}

// ---------------------------------------------------------------------------
// init
// ---------------------------------------------------------------------------
async function init() {
  progress(5, '载入地理数据…');
  await tick();
  const data = await fetch(new URL('data/campus.json', document.baseURI)).then((r) => r.json());
  state.data = data;
  for (const b of data.buildings || []) state.buildingById.set(b.id, b);

  progress(15, '铺展明远湖与校园地坪…');
  await tick();
  await buildGround(scene, data);

  progress(27, '织就道路与桥涵…');
  await tick();
  buildRoads(scene, data);

  progress(40, '砌筑校园楼宇…');
  await tick();
  state.buildingRes = buildBuildings(scene, data);

  progress(57, '铺设运动场…');
  await tick();
  buildSports(scene, data);

  progress(68, '雕琢长桥、校门与不高山…');
  await tick();
  state.landmarkRes = buildLandmarks(scene, data);

  progress(79, '种植草木、点亮路灯…');
  await tick();
  buildVegetation(scene, data);

  progress(83, '唤醒校园的日常…');
  await tick();
  state.life = buildLife(scene, data);

  progress(88, '点亮天空与湖水…');
  await tick();
  state.pickables = [
    ...(state.buildingRes ? state.buildingRes.pickables : []),
    ...(state.landmarkRes ? state.landmarkRes.pickables : []),
  ];

  progress(92, '校准晨昏光影…');
  await tick();
  await attachEnvironment(data);

  buildDock();
  buildTimePresets();
  buildLabels();
  buildHelp();
  buildGuide();
  buildTourDots();

  state.env.setTime(6.72);
  applyNight();
  state.presetId = 'dawn';
  syncTimeUI();
  beginIntro();

  progress(100, '进入江安…');
  composer.render();
  await tick();
  setTimeout(() => {
    loaderEl.classList.add('done');
    state.ready = true;
  }, 380);
}

async function attachEnvironment(data) {
  const water = scene.getObjectByName('water') || null;
  const env = new Environment(renderer, scene, camera, water, { bloomPass: bloom });
  state.env = env;
  env.onChange(() => applyNight());
  collectNightMats();
  void data;
}

// ---------------------------------------------------------------------------
// night lighting
// ---------------------------------------------------------------------------
const nightMats = [];
function collectNightMats() {
  const seen = new Set();
  scene.traverse((o) => {
    const mat = o.material;
    if (!mat) return;
    const arr = Array.isArray(mat) ? mat : [mat];
    for (const m of arr) {
      if (!m || seen.has(m)) continue;
      seen.add(m);
      if (m.userData && (m.userData.emBase != null || m.userData.nightGlow != null)) nightMats.push(m);
    }
  });
}
function applyNight() {
  if (!state.env) return;
  const n = state.env.night;
  for (const m of nightMats) {
    const base = m.userData.emBase;
    const glow = m.userData.nightGlow;
    if (base != null) m.emissiveIntensity = base * n;
    if (glow != null) m.emissiveIntensity = glow * n;
  }
}

// ---------------------------------------------------------------------------
// camera moves
// ---------------------------------------------------------------------------
function beginIntro() {
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const to = viewById.get('overview');
  if (reduce) {
    setCamera(to);
    finishIntro();
    return;
  }
  state.intro = {
    t: 0, dur: 7.4,
    camFrom: new THREE.Vector3(-1350, 860, 1480),
    camTo: new THREE.Vector3(...to.pos),
    tgtFrom: new THREE.Vector3(60, 0, 120),
    tgtTo: new THREE.Vector3(...to.target),
    hourFrom: 6.72, hourTo: 15.55,
  };
  camera.position.copy(state.intro.camFrom);
  controls.target.copy(state.intro.tgtFrom);
  camera.lookAt(controls.target);
  state.activeView = 'overview';
  syncDock();
}

function finishIntro() {
  if (!state.intro) return;
  const to = viewById.get('overview');
  camera.position.set(...to.pos);
  controls.target.set(...to.target);
  camera.lookAt(controls.target);
  state.env.setTime(15.55);
  state.presetId = 'day';
  state.intro = null;
  controls.enabled = true;
  controls.update();
  syncTimeUI();
  syncDock();
  if (!state.welcomed) {
    state.welcomed = true;
    showWelcome();
  } else {
    toast('欢迎来到江安 · 拖拽环视，空格开启自动漫游', 3600);
  }
}

function setCamera(v) {
  camera.position.set(...v.pos);
  controls.target.set(...v.target);
  controls.update();
}

function flyTo(pos, target, dur = 2.4, done = null) {
  state.intro = null;
  state.fly = {
    fromP: camera.position.clone(),
    fromT: controls.target.clone(),
    toP: pos.clone ? pos.clone() : new THREE.Vector3(pos.x, pos.y, pos.z),
    toT: target.clone ? target.clone() : new THREE.Vector3(target.x, target.y, target.z),
    t: 0, dur, done,
  };
  controls.enabled = false;
}

function flyToView(view, dur = 2.6, hours = null) {
  if (!view) return;
  if (state.tour.on) endTour();
  if (hours != null) setHours(hours, 1.6);
  state.activeView = view.id;
  syncDock();
  flyTo(new THREE.Vector3(...view.pos), new THREE.Vector3(...view.target), dur, () => {
    controls.enabled = !state.tour.on;
    controls.update();
  });
}

function stepView(dir) {
  const idx = VIEWPOINTS.findIndex((v) => v.id === state.activeView);
  const next = (idx + dir + VIEWPOINTS.length) % VIEWPOINTS.length;
  flyToView(VIEWPOINTS[idx < 0 ? 0 : next]);
}

function flyToLandmarkKey(key) {
  const vp = VIEWPOINTS.find((v) => v.landmark === key);
  if (vp) {
    flyToView(vp);
    return;
  }
  const label = (state.data.labels || []).find((l) => LABEL_LANDMARK[l.id] === key);
  if (!label) return;
  const target = new THREE.Vector3(label.x, Math.max(6, (label.y || 20) * 0.35), label.z);
  const dir = tmpV.copy(camera.position).sub(target);
  dir.y = 0;
  if (dir.lengthSq() < 1) dir.set(0.65, 0, 0.76);
  dir.normalize();
  const pos = target.clone().addScaledVector(dir, 200).add(new THREE.Vector3(0, 95, 0));
  flyTo(pos, target, 2.4, () => { controls.enabled = true; controls.update(); });
  state.activeView = null;
  syncDock();
}

// ---------------------------------------------------------------------------
// time
// ---------------------------------------------------------------------------
function setHours(h, dur = 1.4, label = null) {
  if (!state.env) return;
  const from = state.env.hours;
  state.timeDesc = label;
  if (Math.abs(from - h) < 0.002) {
    state.env.setTime(h);
    return;
  }
  state.timeTween = { from, to: h, t: 0, dur };
}

function cycleTime() {
  const cur = state.env.hours;
  let idx = TIME_PRESETS.findIndex((p) => Math.abs(p.hours - cur) < 0.4);
  idx = (idx + 1) % TIME_PRESETS.length;
  setLapse(false);
  state.presetId = TIME_PRESETS[idx].id;
  state.timeDesc = null;
  setHours(TIME_PRESETS[idx].hours, 1.6);
  syncTimeUI();
  toast(`光影 · ${TIME_PRESETS[idx].name}　${TIME_PRESETS[idx].desc}`);
}

function setLapse(on) {
  if (state.lapse === on) return;
  state.lapse = on;
  if (on) {
    state.timeTween = null;
    state.timeDesc = '时光流转 · 光影随行';
    toast('时光流转 · 约一分钟看完一昼夜', 2400);
  } else {
    state.timeDesc = null;
  }
  const btn = $('#timeLapse');
  if (btn) btn.classList.toggle('is-on', state.lapse);
}

function updateLapse(dt) {
  if (!state.lapse || state.intro || state.timeTween) return;
  let h = state.env.hours + dt * 0.42;
  if (h > 23.5) h = 4.5;
  state.env.setTime(h);
  const p = presetFor(h);
  state.presetId = p ? p.id : null;
}

function syncTimeUI() {
  $$('.preset').forEach((b) => b.classList.toggle('is-on', b.dataset.id === state.presetId));
  const h = state.env ? state.env.hours : 15.55;
  $('#timeNow').textContent = formatTime(h);
  const p = presetFor(h);
  $('#timeDesc').textContent = state.timeDesc
    || (p ? `${p.name} · ${p.desc}` : '自定义 · 光影随心');
  const slider = $('#timeSlider');
  if (document.activeElement !== slider) slider.value = String(h);
}

// ---------------------------------------------------------------------------
// UI builders
// ---------------------------------------------------------------------------
function buildDock() {
  const inner = $('#dockInner');
  VIEWPOINTS.forEach((v, i) => {
    const b = document.createElement('button');
    b.className = 'dock-btn' + (v.id === 'overview' ? ' is-on' : '');
    b.dataset.id = v.id;
    b.innerHTML = `<b>${String(i + 1).padStart(2, '0')}</b><span>${v.name}</span>`;
    b.title = `${v.name} · ${v.sub}`;
    b.addEventListener('click', () => flyToView(v));
    inner.appendChild(b);
  });
}
function syncDock() {
  $$('.dock-btn').forEach((b) => b.classList.toggle('is-on', b.dataset.id === state.activeView));
}

function buildTimePresets() {
  const wrap = $('#timePresets');
  for (const p of TIME_PRESETS) {
    const b = document.createElement('button');
    b.className = 'preset' + (p.id === state.presetId ? ' is-on' : '');
    b.dataset.id = p.id;
    b.innerHTML = `<b>${p.name}</b><i>${p.desc} · ${formatTime(p.hours)}</i>`;
    b.addEventListener('click', () => {
      setLapse(false);
      state.presetId = p.id;
      state.timeDesc = null;
      setHours(p.hours, 1.8);
      syncTimeUI();
    });
    wrap.appendChild(b);
  }
  $('#timeSlider').addEventListener('input', (e) => {
    setLapse(false);
    state.presetId = null;
    state.timeTween = null;
    state.timeDesc = '自定义 · 光影随心';
    state.env.setTime(parseFloat(e.target.value));
    syncTimeUI();
  });
  $('#timeLapse').addEventListener('click', () => setLapse(!state.lapse));
}

function buildLabels() {
  labelsEl.innerHTML = '';
  state.labelNodes = [];
  for (const L of state.data.labels || []) {
    const el = document.createElement('button');
    el.className = 'lbl' + (L.primary ? ' primary' : '') + (L.kind === 'area' ? ' ghost' : '');
    el.type = 'button';
    el.textContent = L.text;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      onLabelClick(L);
    });
    labelsEl.appendChild(el);
    state.labelNodes.push({
      el,
      pos: new THREE.Vector3(L.x, L.y ?? 20, L.z),
      maxDist: L.maxDist || 1700,
      primary: !!L.primary,
    });
  }
}

function buildHelp() {
  const ul = $('#helpList');
  ul.innerHTML = '';
  for (const [k, v] of SHORTCUTS) {
    const li = document.createElement('li');
    li.innerHTML = `<span>${v}</span><kbd>${k}</kbd>`;
    ul.appendChild(li);
  }
  $('#helpClose').addEventListener('click', () => helpEl.classList.add('hidden'));
  helpEl.addEventListener('click', (e) => {
    if (e.target === helpEl) helpEl.classList.add('hidden');
  });
}

function buildGuide() {
  const grid = $('#guideGrid');
  grid.innerHTML = '';
  $('#gsBuildings').textContent = String((state.data.buildings || []).length);
  $('#gsViews').textContent = String(VIEWPOINTS.length);
  $('#gsStops').textContent = String(TOUR.length);
  for (const v of VIEWPOINTS) {
    if (v.id === 'overview' || !v.landmark) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `<b>${v.name}</b><span>${v.sub}</span>`;
    b.addEventListener('click', () => {
      closeGuide();
      flyToView(v);
      if (v.landmark) openLandmarkInfo(v.landmark);
    });
    grid.appendChild(b);
  }
  $('#guideClose').addEventListener('click', closeGuide);
  guideEl.addEventListener('click', (e) => { if (e.target === guideEl) closeGuide(); });
}

function openGuide() {
  hideWelcome();
  helpEl.classList.add('hidden');
  timePanelEl.classList.add('hidden');
  state.timeOpen = false;
  $('#btnTime').classList.remove('is-on');
  guideEl.classList.remove('hidden');
}
function closeGuide() { guideEl.classList.add('hidden'); }

let welcomeTimer = 0;
function showWelcome() {
  const n = $('#wlStops');
  if (n) n.textContent = String(TOUR.length);
  welcomeEl.classList.remove('hidden');
  clearTimeout(welcomeTimer);
  welcomeTimer = setTimeout(hideWelcome, 16000);
}
function hideWelcome() {
  clearTimeout(welcomeTimer);
  welcomeEl.classList.add('hidden');
}
$('#wlTour').addEventListener('click', () => { hideWelcome(); startTour(); });
$('#wlGuide').addEventListener('click', () => openGuide());
$('#wlLater').addEventListener('click', hideWelcome);
$('#wlClose').addEventListener('click', hideWelcome);

let tourDots = [];
function buildTourDots() {
  const wrap = $('#capDots');
  wrap.innerHTML = '';
  tourDots = TOUR.map(() => {
    const i = document.createElement('i');
    wrap.appendChild(i);
    return i;
  });
}

// ---------------------------------------------------------------------------
// info card
// ---------------------------------------------------------------------------
function showInfo({ title, sub, tags = [], text = '', kicker = 'CAMPUS LANDMARK', foot = '' }, landmarkKey = null) {
  $('#infoKicker').textContent = kicker;
  $('#infoTitle').textContent = title;
  $('#infoSub').textContent = sub || '';
  const tg = $('#infoTags');
  tg.innerHTML = '';
  for (const t of tags.filter(Boolean).slice(0, 4)) {
    const s = document.createElement('span');
    s.textContent = t;
    tg.appendChild(s);
  }
  $('#infoText').textContent = text || '';
  $('#infoFoot').innerHTML = foot;
  infoEl.classList.remove('hidden');
  state.activeLandmark = landmarkKey;
}
function hideInfo() {
  infoEl.classList.add('hidden');
  state.activeLandmark = null;
}

function openLandmarkInfo(key, { fly = false } = {}) {
  const info = LANDMARKS[key] || EXTRA_INFO[key];
  if (!info) return;
  showInfo({ ...info, kicker: 'CAMPUS LANDMARK' }, key);
  if (state.life) state.life.trigger(key);
  if (fly) flyToLandmarkKey(key);
}

function buildingInfo(b) {
  const landmarkKey = b.landmark && LANDMARKS[b.landmark] ? b.landmark : null;
  if (landmarkKey) {
    return { ...LANDMARKS[landmarkKey], key: landmarkKey };
  }
  const kindLabel = KIND_LABEL[b.kind] || '校园建筑';
  const gen = GENERIC_INFO[b.kind] || GENERIC_INFO.academic;
  const tags = [kindLabel];
  if (b.alias) tags.push(b.alias);
  if (b.floors) tags.push(`${b.floors} 层`);
  if (b.area) tags.push(`约 ${Math.round(b.area).toLocaleString()} ㎡`);
  return {
    title: b.name || gen.title,
    sub: gen.sub,
    tags,
    text: gen.text || `江安校区的${kindLabel}，${b.floors ? `地上约 ${b.floors} 层，` : ''}${b.area ? `建筑面积约 ${Math.round(b.area).toLocaleString()} 平方米，` : ''}与周边的水系、绿地与步道共同构成校园日常。`,
    key: null,
  };
}

function openBuildingInfo(b) {
  const info = buildingInfo(b);
  const footLeft = 'SICHUAN UNIVERSITY · JIANG\'AN';
  const footRight = b.area ? `≈ ${Math.round(b.area).toLocaleString()} ㎡` : 'CAMPUS';
  showInfo({
    ...info,
    kicker: info.key ? 'CAMPUS LANDMARK' : 'CAMPUS BUILDING',
    foot: `<span>${footLeft}</span><span>${footRight}</span>`,
  }, info.key);
  if (info.key && state.life) state.life.trigger(info.key);
}

function onLabelClick(L) {
  const key = LABEL_LANDMARK[L.id];
  if (key && (LANDMARKS[key] || EXTRA_INFO[key])) {
    openLandmarkInfo(key, { fly: true });
  }
}

// ---------------------------------------------------------------------------
// picking
// ---------------------------------------------------------------------------
function pickAt(clientX, clientY, objects = state.pickables) {
  const rect = renderer.domElement.getBoundingClientRect();
  ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(objects, false);
  for (const h of hits) {
    if (!h.object.visible) continue;
    const ud = h.object.userData || {};
    if (ud.buildingId != null || ud.landmarkId) return h.object;
  }
  return null;
}

function meshLandmarkInfo(obj) {
  const id = obj.userData.landmarkId;
  if (!id) return null;
  const info = LANDMARKS[id] || EXTRA_INFO[id];
  if (!info) return null;
  return { id, info };
}

function focusObject(obj) {
  obj.updateWorldMatrix(true, false);
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const dir = new THREE.Vector3(camera.position.x - center.x, 0, camera.position.z - center.z);
  if (dir.lengthSq() < 1) dir.set(0.65, 0, 0.76);
  dir.normalize();
  const dist = clamp(Math.max(size.x, size.z) * 1.05 + size.y * 0.8, 60, 420);
  const target = new THREE.Vector3(center.x, Math.max(center.y, size.y * 0.3), center.z);
  const pos = target.clone().addScaledVector(dir, dist).add(new THREE.Vector3(0, dist * 0.5 + 10, 0));
  flyTo(pos, target, 2.3, () => { controls.enabled = true; controls.update(); });
}

function focusBuilding(b) {
  if (!b || !b.frame) return;
  const target = new THREE.Vector3(b.frame.cx, Math.min((b.height || 12) * 0.45, 26), b.frame.cz);
  const dir = new THREE.Vector3(camera.position.x - target.x, 0, camera.position.z - target.z);
  if (dir.lengthSq() < 1) dir.set(0.65, 0, 0.76);
  dir.normalize();
  const dist = clamp(Math.sqrt(b.area || 2500) * 2.7, 55, 240);
  const pos = target.clone().addScaledVector(dir, dist).add(new THREE.Vector3(0, dist * 0.5 + 8, 0));
  flyTo(pos, target, 2.2, () => { controls.enabled = true; controls.update(); });
  state.activeView = null;
  syncDock();
}

function handleClick(x, y) {
  const obj = pickAt(x, y);
  if (!obj) return;
  const ud = obj.userData || {};
  if (ud.buildingId != null) {
    const b = state.buildingById.get(ud.buildingId);
    if (b) openBuildingInfo(b);
    return;
  }
  const lm = meshLandmarkInfo(obj);
  if (lm) openLandmarkInfo(lm.id);
}

function handleDouble(x, y) {
  const obj = pickAt(x, y);
  if (!obj) return;
  const ud = obj.userData || {};
  if (ud.buildingId != null) {
    const b = state.buildingById.get(ud.buildingId);
    if (b) focusBuilding(b);
    return;
  }
  const lm = meshLandmarkInfo(obj);
  if (lm) {
    focusObject(obj);
    openLandmarkInfo(lm.id);
  }
}

// ---------------------------------------------------------------------------
// tooltip
// ---------------------------------------------------------------------------
function hoverName(obj) {
  const ud = obj.userData || {};
  if (ud.buildingId != null) {
    const b = state.buildingById.get(ud.buildingId);
    return b ? (b.name || KIND_LABEL[b.kind] || '校园建筑') : '校园建筑';
  }
  const id = ud.landmarkId;
  if (id) {
    const info = LANDMARKS[id] || EXTRA_INFO[id];
    return info ? info.title : '校园地标';
  }
  return '';
}

function updateHover(now) {
  if (state.photo || state.intro || state.fly) {
    tipEl.classList.add('hidden');
    return;
  }
  if (now - state.hover.last < 110) return;
  state.hover.last = now;
  if (!state.hover.dirty) return;
  state.hover.dirty = false;
  const obj = pickAt(state.hover.x, state.hover.y);
  if (obj) {
    const name = hoverName(obj);
    if (name) {
      tipEl.textContent = name;
      tipEl.style.left = state.hover.x + 'px';
      tipEl.style.top = state.hover.y + 'px';
      tipEl.classList.remove('hidden');
      renderer.domElement.style.cursor = 'pointer';
      state.hover.hit = true;
      return;
    }
  }
  tipEl.classList.add('hidden');
  renderer.domElement.style.cursor = 'grab';
  state.hover.hit = false;
}

// ---------------------------------------------------------------------------
// tour
// ---------------------------------------------------------------------------
function startTour() {
  hideInfo();
  hideWelcome();
  setLapse(false);
  state.timeOpen = false;
  timePanelEl.classList.add('hidden');
  $('#btnTime').classList.remove('is-on');
  state.tour = { on: true, paused: false, idx: 0, t: 0 };
  document.body.classList.add('touring');
  $('#btnTour').classList.add('is-on');
  captionEl.classList.remove('hidden');
  showTourStop();
  toast('自动漫游开始 · 空格暂停', 2200);
}

function showTourStop() {
  const stop = TOUR[state.tour.idx];
  state.tour.t = 0;
  const view = viewById.get(stop.view) || VIEWPOINTS[0];
  state.activeView = view.id;
  syncDock();
  setHours(stop.hours, 1.8);
  flyTo(new THREE.Vector3(...view.pos), new THREE.Vector3(...view.target), 2.8);
  $('#capIdx').textContent = `${String(state.tour.idx + 1).padStart(2, '0')} / ${String(TOUR.length).padStart(2, '0')}`;
  $('#capTitle').textContent = stop.caption;
  $('#capLine').textContent = stop.line;
  tourDots.forEach((d, i) => d.classList.toggle('on', i === state.tour.idx));
  $('#capPause').textContent = state.tour.paused ? '继续' : '暂停';
  if (state.life && view.landmark) state.life.trigger(view.landmark);
}

function nextTourStop() {
  if (state.tour.idx >= TOUR.length - 1) {
    endTour();
    toast('漫游结束 · 可自由探索校园', 2600);
    return;
  }
  state.tour.idx += 1;
  showTourStop();
}

function prevTourStop() {
  state.tour.idx = Math.max(0, state.tour.idx - 1);
  showTourStop();
}

function toggleTourPause() {
  if (!state.tour.on) return;
  state.tour.paused = !state.tour.paused;
  $('#capPause').textContent = state.tour.paused ? '继续' : '暂停';
}

function endTour() {
  state.tour.on = false;
  state.tour.paused = false;
  document.body.classList.remove('touring');
  $('#btnTour').classList.remove('is-on');
  captionEl.classList.add('hidden');
  controls.enabled = true;
  controls.update();
}

// ---------------------------------------------------------------------------
// modes
// ---------------------------------------------------------------------------
function togglePhoto() {
  state.photo = !state.photo;
  document.body.classList.toggle('photo', state.photo);
  $('#btnPhoto').classList.toggle('is-on', state.photo);
  if (state.photo) {
    hideInfo();
    helpEl.classList.add('hidden');
    guideEl.classList.add('hidden');
    hideWelcome();
    timePanelEl.classList.add('hidden');
    state.timeOpen = false;
    $('#btnTime').classList.remove('is-on');
    toast('纯净摄影模式 · H 或 Esc 退出', 2400);
  } else {
    toast('已退出摄影模式', 1600);
  }
}

function toggleLabels() {
  state.labelsOn = !state.labelsOn;
  labelsEl.style.display = state.labelsOn ? 'block' : 'none';
  $('#btnLabels').classList.toggle('is-on', state.labelsOn);
  toast(state.labelsOn ? '校园标注已开启' : '校园标注已隐藏', 1500);
}

function toggleTimePanel() {
  state.timeOpen = !state.timeOpen;
  timePanelEl.classList.toggle('hidden', !state.timeOpen);
  $('#btnTime').classList.toggle('is-on', state.timeOpen);
}

function openHelp() {
  guideEl.classList.add('hidden');
  hideWelcome();
  helpEl.classList.remove('hidden');
  timePanelEl.classList.add('hidden');
  state.timeOpen = false;
  $('#btnTime').classList.remove('is-on');
}

function escape() {
  if (!guideEl.classList.contains('hidden')) { closeGuide(); return; }
  if (!helpEl.classList.contains('hidden')) { helpEl.classList.add('hidden'); return; }
  if (!welcomeEl.classList.contains('hidden')) { hideWelcome(); return; }
  if (state.photo) { togglePhoto(); return; }
  if (state.tour.on) { endTour(); return; }
  if (state.timeOpen) { toggleTimePanel(); return; }
  if (!infoEl.classList.contains('hidden')) { hideInfo(); return; }
}

// ---------------------------------------------------------------------------
// minimap
// ---------------------------------------------------------------------------
const MAP = { x0: -1150, x1: 1320, z0: -980, z1: 942 };
let mapStatic = null;
let mapCtx = null;

function mapPx(x, z) {
  const c = $('#minimap');
  return [
    ((x - MAP.x0) / (MAP.x1 - MAP.x0)) * c.width,
    ((z - MAP.z0) / (MAP.z1 - MAP.z0)) * c.height,
  ];
}

function ringPath(ctx, ring) {
  if (!ring || ring.length < 3) return false;
  ring.forEach(([x, z], i) => {
    const [px, py] = mapPx(x, z);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
  return true;
}

function buildMinimap() {
  const c = $('#minimap');
  mapCtx = c.getContext('2d');
  const off = document.createElement('canvas');
  off.width = c.width; off.height = c.height;
  const g = off.getContext('2d');
  const W = c.width, H = c.height;

  g.fillStyle = '#eee7d5';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(90, 100, 80, 0.08)';
  g.lineWidth = 1;
  for (let x = 0; x <= W; x += 46) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 0; y <= H; y += 46) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }

  const data = state.data;
  // campus
  g.beginPath();
  for (const poly of data.grounds.campus || []) {
    ringPath(g, poly.o);
    for (const hole of poly.h || []) ringPath(g, hole);
  }
  g.fillStyle = '#e4e5cd';
  g.fill('evenodd');
  // greens
  g.beginPath();
  for (const gr of data.greens || []) for (const poly of gr.polys || []) ringPath(g, poly.o);
  g.fillStyle = 'rgba(154, 176, 120, 0.5)';
  g.fill('evenodd');
  // plazas
  g.beginPath();
  for (const p of data.plazas || []) ringPath(g, p.outer);
  g.fillStyle = '#ddd2b8';
  g.fill('evenodd');
  // pitches
  g.beginPath();
  for (const p of data.pitches || []) ringPath(g, p.outer);
  g.fillStyle = '#d3c3a7';
  g.fill('evenodd');
  // water
  g.beginPath();
  for (const w of data.waterAreas || []) for (const poly of w.polys || []) ringPath(g, poly.o);
  g.fillStyle = '#a9c3c6';
  g.fill('evenodd');
  g.strokeStyle = 'rgba(120, 150, 152, 0.5)';
  g.lineWidth = 1;
  g.stroke();

  // roads
  for (const r of data.roads || []) {
    if (!r.path || r.path.length < 2) continue;
    g.beginPath();
    r.path.forEach(([x, z], i) => {
      const [px, py] = mapPx(x, z);
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    });
    const lw = clamp((r.width || 6) * 0.055, 0.5, 2.6);
    g.strokeStyle = r.bridge ? 'rgba(150, 128, 96, 0.85)' : 'rgba(168, 148, 116, 0.55)';
    g.lineWidth = lw;
    g.stroke();
  }
  // boundary
  g.beginPath();
  ringPath(g, data.boundary);
  g.strokeStyle = 'rgba(84, 102, 78, 0.75)';
  g.lineWidth = 1.6;
  g.stroke();

  g.fillStyle = 'rgba(70, 84, 64, 0.4)';
  g.font = '600 15px "Songti SC", serif';
  g.textAlign = 'center';
  const [cx, cy] = mapPx(60, 100);
  g.fillText('江 安 校 区', cx, cy - 96);
  mapStatic = off;
}

function drawMinimap() {
  const c = $('#minimap');
  if (!mapCtx || !mapStatic || c.offsetParent === null) return;
  mapCtx.clearRect(0, 0, c.width, c.height);
  mapCtx.drawImage(mapStatic, 0, 0);

  const [tx, ty] = mapPx(controls.target.x, controls.target.z);
  const [cx, cyy] = mapPx(camera.position.x, camera.position.z);
  const px = clamp(cx, 6, c.width - 6);
  const py = clamp(cyy, 6, c.height - 6);

  mapCtx.strokeStyle = 'rgba(166, 61, 43, 0.45)';
  mapCtx.lineWidth = 1;
  mapCtx.setLineDash([3, 4]);
  mapCtx.beginPath();
  mapCtx.moveTo(px, py);
  mapCtx.lineTo(tx, ty);
  mapCtx.stroke();
  mapCtx.setLineDash([]);

  mapCtx.fillStyle = 'rgba(166, 61, 43, 0.16)';
  mapCtx.beginPath();
  mapCtx.arc(tx, ty, 10, 0, Math.PI * 2);
  mapCtx.fill();
  mapCtx.fillStyle = '#a63d2b';
  mapCtx.beginPath();
  mapCtx.arc(tx, ty, 3.2, 0, Math.PI * 2);
  mapCtx.fill();

  const ang = Math.atan2(ty - py, tx - px);
  mapCtx.save();
  mapCtx.translate(px, py);
  mapCtx.rotate(ang);
  mapCtx.fillStyle = '#3c4a3e';
  mapCtx.beginPath();
  mapCtx.moveTo(8, 0);
  mapCtx.lineTo(-4.6, 4.4);
  mapCtx.lineTo(-4.6, -4.4);
  mapCtx.closePath();
  mapCtx.fill();
  mapCtx.restore();
}

// ---------------------------------------------------------------------------
// labels
// ---------------------------------------------------------------------------
function updateLabels() {
  if (!state.labelsOn || state.photo) return;
  const w = window.innerWidth, h = window.innerHeight;
  const vis = [];
  for (const n of state.labelNodes) {
    const dist = camera.position.distanceTo(n.pos);
    const fade = 1 - smoothstep(n.maxDist * 0.6, n.maxDist, dist);
    tmpV.copy(n.pos).project(camera);
    if (fade <= 0.02 || tmpV.z > 1 || tmpV.z < -1) {
      n.el.style.opacity = '0';
      n.el.style.pointerEvents = 'none';
      continue;
    }
    const x = (tmpV.x * 0.5 + 0.5) * w;
    const y = (-tmpV.y * 0.5 + 0.5) * h;
    if (x < -80 || x > w + 80 || y < -60 || y > h + 20) {
      n.el.style.opacity = '0';
      n.el.style.pointerEvents = 'none';
      continue;
    }
    vis.push({ n, x, y, fade, dist });
  }
  vis.sort((a, b) => (b.n.primary - a.n.primary) || (a.dist - b.dist));
  const rects = [];
  for (const v of vis) {
    const n = v.n;
    if (!n.w) {
      n.w = n.el.offsetWidth || 120;
      n.h = n.el.offsetHeight || 26;
    }
    const rx = v.x - n.w / 2, ry = v.y - n.h, rr = v.x + n.w / 2, rb = v.y;
    let hit = false;
    for (const r of rects) {
      if (rx < r.rr && rr > r.rx && ry < r.rb && rb > r.ry) { hit = true; break; }
    }
    if (hit && !n.primary) {
      n.el.style.opacity = '0';
      n.el.style.pointerEvents = 'none';
      continue;
    }
    rects.push({ rx, ry, rr, rb });
    n.el.style.transform = `translate(-50%, -100%) translate(${v.x.toFixed(1)}px, ${v.y.toFixed(1)}px)`;
    n.el.style.opacity = String(Math.min(1, v.fade * 1.3));
    n.el.style.pointerEvents = 'auto';
  }
}

// ---------------------------------------------------------------------------
// input
// ---------------------------------------------------------------------------
let down = null;
const canvasEl = renderer.domElement;

canvasEl.addEventListener('pointerdown', (e) => {
  if (state.intro) { finishIntro(); return; }
  down = { x: e.clientX, y: e.clientY, t: performance.now(), button: e.button };
});
canvasEl.addEventListener('pointermove', (e) => {
  state.hover.x = e.clientX;
  state.hover.y = e.clientY;
  state.hover.dirty = true;
  if (state.intro) tipEl.classList.add('hidden');
});
canvasEl.addEventListener('pointerup', (e) => {
  if (!down) return;
  const wasDown = down;
  down = null;
  const dx = e.clientX - wasDown.x;
  const dy = e.clientY - wasDown.y;
  const dt = performance.now() - wasDown.t;
  if (e.button === 0 && Math.hypot(dx, dy) < 6 && dt < 650) {
    handleClick(e.clientX, e.clientY);
  }
});
canvasEl.addEventListener('pointerleave', () => {
  tipEl.classList.add('hidden');
  state.hover.hit = false;
  state.hover.dirty = false;
});
canvasEl.addEventListener('pointerdown', () => {
  canvasEl.style.cursor = 'grabbing';
});
window.addEventListener('pointerup', () => {
  canvasEl.style.cursor = 'grab';
});
canvasEl.addEventListener('dblclick', (e) => {
  if (state.intro) return;
  handleDouble(e.clientX, e.clientY);
});
canvasEl.addEventListener('wheel', () => {
  if (state.intro) finishIntro();
}, { passive: true });

$('#btnGuide').addEventListener('click', () => {
  if (guideEl.classList.contains('hidden')) openGuide(); else closeGuide();
});
$('#btnTour').addEventListener('click', () => {
  if (state.tour.on) toggleTourPause(); else startTour();
});
$('#btnTime').addEventListener('click', toggleTimePanel);
$('#btnLabels').addEventListener('click', toggleLabels);
$('#btnPhoto').addEventListener('click', togglePhoto);
$('#btnHelp').addEventListener('click', openHelp);
$('#timeClose').addEventListener('click', toggleTimePanel);
$('#infoClose').addEventListener('click', hideInfo);
$('#capPause').addEventListener('click', toggleTourPause);
$('#capNext').addEventListener('click', nextTourStop);
$('#capStop').addEventListener('click', endTour);

$('#minimap').addEventListener('click', (e) => {
  const c = e.currentTarget;
  const rect = c.getBoundingClientRect();
  const mx = (e.clientX - rect.left) / rect.width;
  const my = (e.clientY - rect.top) / rect.height;
  const wx = MAP.x0 + mx * (MAP.x1 - MAP.x0);
  const wz = MAP.z0 + my * (MAP.z1 - MAP.z0);
  const target = new THREE.Vector3(wx, 4, wz);
  const offset = tmpV.copy(camera.position).sub(controls.target);
  const len = offset.length();
  offset.setLength(clamp(len, 80, 1500));
  if (state.tour.on) endTour();
  flyTo(target.clone().add(offset), target, 1.8, () => { controls.enabled = true; controls.update(); });
  state.activeView = null;
  syncDock();
  toast('飞往地图所选位置', 1400);
});

window.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
    if (e.key === 'Escape') e.target.blur();
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    if (state.tour.on) toggleTourPause(); else startTour();
  } else if (e.code === 'ArrowLeft') {
    e.preventDefault(); stepView(-1);
  } else if (e.code === 'ArrowRight') {
    e.preventDefault(); stepView(1);
  } else if (e.code === 'KeyT') {
    cycleTime();
  } else if (e.code === 'KeyG') {
    if (guideEl.classList.contains('hidden')) openGuide(); else closeGuide();
  } else if (e.code === 'KeyL') {
    toggleLabels();
  } else if (e.code === 'KeyH') {
    togglePhoto();
  } else if (e.code === 'Escape') {
    escape();
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setPixelRatio(dpr);
  composer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------------------
// frame loop
// ---------------------------------------------------------------------------
let last = performance.now();
let slowAcc = 0, slowN = 0;

function updateIntro(dt) {
  const it = state.intro;
  if (!it) return;
  it.t += dt;
  const k = easeInOutCubic(clamp(it.t / it.dur, 0, 1));
  camera.position.lerpVectors(it.camFrom, it.camTo, k);
  controls.target.lerpVectors(it.tgtFrom, it.tgtTo, k);
  camera.lookAt(controls.target);
  const h = it.hourFrom + (it.hourTo - it.hourFrom) * smoothstep(0.12, 0.86, k);
  state.env.setTime(h);
  if (it.t >= it.dur) finishIntro();
}

function updateFly(dt) {
  const f = state.fly;
  if (!f) return;
  f.t += dt;
  const k = easeInOutCubic(clamp(f.t / f.dur, 0, 1));
  camera.position.lerpVectors(f.fromP, f.toP, k);
  controls.target.lerpVectors(f.fromT, f.toT, k);
  camera.lookAt(controls.target);
  if (f.t >= f.dur) {
    state.fly = null;
    controls.enabled = !state.tour.on;
    controls.update();
    if (f.done) f.done();
  }
}

function updateTimeTween(dt) {
  const tw = state.timeTween;
  if (!tw) return;
  tw.t += dt;
  const k = easeInOutCubic(clamp(tw.t / tw.dur, 0, 1));
  state.env.setTime(tw.from + (tw.to - tw.from) * k);
  if (tw.t >= tw.dur) state.timeTween = null;
}

function updateTour(dt) {
  if (!state.tour.on || state.tour.paused) return;
  state.tour.t += dt;
  const stop = TOUR[state.tour.idx];
  if (stop && state.tour.t >= stop.dur) nextTourStop();
}

function adapt(dt) {
  slowAcc += dt;
  slowN += 1;
  if (slowN >= 90) {
    const avg = slowAcc / slowN;
    slowAcc = 0; slowN = 0;
    const dprNow = renderer.getPixelRatio();
    if (avg > 0.036 && dprNow > 1.05) {
      dpr = Math.max(1, dprNow - 0.2);
      renderer.setPixelRatio(dpr);
      composer.setPixelRatio(dpr);
      composer.setSize(window.innerWidth, window.innerHeight);
    }
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (!Number.isFinite(dt) || dt <= 0) dt = 0.016;
  dt = Math.min(dt, 0.05);
  state.frames += 1;

  if (state.intro) updateIntro(dt);
  updateFly(dt);
  updateTimeTween(dt);
  updateLapse(dt);
  updateTour(dt);
  state.env.update(dt);
  if (state.life) state.life.update(dt, state.env);
  if (!state.intro && !state.fly) controls.update();

  state.uiClock += dt;
  if (state.uiClock > 0.18) {
    state.uiClock = 0;
    syncTimeUI();
  }

  updateLabels();
  state.mapClock += dt;
  if (state.mapClock > 0.12) {
    state.mapClock = 0;
    drawMinimap();
  }
  updateHover(now);
  composer.render();
  adapt(dt);
}

// ---------------------------------------------------------------------------
// debug hooks for screenshots
// ---------------------------------------------------------------------------
function snapView(id, hours = null) {
  const v = viewById.get(id);
  if (!v) return false;
  state.intro = null;
  state.fly = null;
  if (state.tour.on) endTour();
  if (hours != null) {
    state.env.setTime(hours);
    state.env.regenerateEnvMap();
    applyNight();
  }
  camera.position.set(...v.pos);
  controls.target.set(...v.target);
  controls.enabled = true;
  controls.update();
  camera.updateMatrixWorld();
  state.activeView = v.id;
  syncDock();
  syncTimeUI();
  drawMinimap();
  updateLabels();
  composer.render();
  return true;
}

window.__campus = {
  get ready() { return state.ready; },
  snap: snapView,
  cam: (pos, target) => {
    state.intro = null;
    state.fly = null;
    camera.position.set(...pos);
    controls.target.set(...target);
    controls.enabled = true;
    controls.update();
    camera.updateMatrixWorld();
    drawMinimap();
    updateLabels();
    composer.render();
    return true;
  },
  hideUI: () => document.body.classList.add('photo'),
  showUI: () => document.body.classList.remove('photo'),
  time: (h) => { state.env.setTime(h); state.env.regenerateEnvMap(); applyNight(); syncTimeUI(); },
  trigger: (k) => (state.life ? state.life.trigger(k) : false),
  life: () => (state.life ? { ...state.life.counts, ...state.life.debug(), busRouteLen: state.life.busRouteLen } : null),
  guide: (on) => { if (on) openGuide(); else closeGuide(); },
  state: () => ({
    pos: camera.position.toArray(),
    target: controls.target.toArray(),
    night: state.env.night,
    hours: state.env.hours,
    buildings: state.buildingRes ? state.buildingRes.count : 0,
    custom: state.buildingRes ? state.buildingRes.customCount : 0,
    frames: state.frames,
  }),
};

// ---------------------------------------------------------------------------
init().then(() => {
  buildMinimap();
  requestAnimationFrame(frame);
}).catch((e) => {
  showFatal(e);
  progress(100, '生成失败，请刷新重试');
});