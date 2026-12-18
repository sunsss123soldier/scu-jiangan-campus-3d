import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { cloudTexture, moonTexture, starTexture } from './textures.js';
import { smoothstep, clamp, mulberry32, TAU } from './utils.js';

const SUNRISE = 6.35;
const SUNSET = 18.95;
const DAYLEN = SUNSET - SUNRISE;
const CENTER = new THREE.Vector3(40, 0, 30);

const PAL = {
  fogNight: '#0c1626', fogGoldAM: '#e3c8b8', fogGoldPM: '#e9b287', fogDay: '#c8d8e0',
  hemiSkyNight: '#1b2c52', hemiSkyGold: '#ffd7bd', hemiSkyDay: '#cfe2ff',
  hemiGndNight: '#0d131c', hemiGndGold: '#6f6152', hemiGndDay: '#88907b',
  waterNight: '#06131d', waterGold: '#274452', waterDay: '#165a63',
};
const C = {};
for (const k in PAL) C[k] = new THREE.Color(PAL[k]);

export class Environment {
  constructor(renderer, scene, camera, water, opts = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.water = water;
    this.bloomPass = opts.bloomPass || null;
    this.listeners = [];
    this.hours = 15.55;
    this.night = 0;       // 0 day .. 1 deep night (lamps, windows, stars)
    this.twilight = 0;    // 0 day .. 1 golden hour
    this.sunDir = new THREE.Vector3(0.3, 0.8, 0.3).normalize();
    this.moonDir = new THREE.Vector3(-0.3, 0.6, -0.5).normalize();
    this._tmpA = new THREE.Color();
    this._tmpB = new THREE.Color();
    this._envDirty = true;
    this._envImmediate = true;
    this._lastEnvTime = -1e9;
    this._skyUniformValues = null;

    this._buildSky();
    this._buildNightDome();
    this._buildLights();
    this._buildClouds();
    this._buildStars();
    this._buildMoon();
    this.setTime(this.hours);
  }

  onChange(fn) { this.listeners.push(fn); }

  _buildSky() {
    const sky = new Sky();
    sky.scale.setScalar(420000);
    sky.name = 'sky';
    sky.frustumCulled = false;
    this.sky = sky;
    this.scene.add(sky);
    this.envScene = new THREE.Scene();
    this.envSky = new Sky();
    this.envSky.scale.setScalar(2000);
    this.envScene.add(this.envSky);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = null;
  }

  _buildNightDome() {
    const geo = new THREE.SphereGeometry(300000, 32, 16);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uOpacity: { value: 0 },
        uHorizon: { value: new THREE.Color('#101c2e') },
        uZenith: { value: new THREE.Color('#04080f') },
      },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: [
        'varying vec3 vDir;',
        'uniform float uOpacity;',
        'uniform vec3 uHorizon;',
        'uniform vec3 uZenith;',
        'void main(){',
        '  float t = pow(clamp(vDir.y * 1.7, 0.0, 1.0), 0.62);',
        '  vec3 col = mix(uHorizon, uZenith, t);',
        '  gl_FragColor = vec4(col, uOpacity);',
        '}',
      ].join('\n'),
      side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: true, fog: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'night-dome';
    mesh.frustumCulled = false;
    mesh.renderOrder = -20;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.scene.add(mesh);
    this.nightDome = mesh;
  }

  _buildLights() {
    const hemi = new THREE.HemisphereLight('#cfe2ff', '#88907b', 0.8);
    this.scene.add(hemi);
    this.hemi = hemi;

    const sun = new THREE.DirectionalLight('#fff3df', 3.2);
    sun.castShadow = true;
    const size = this.renderer.capabilities.maxTextureSize >= 8192 ? 4096 : 2048;
    sun.shadow.mapSize.set(size, size);
    const sc = sun.shadow.camera;
    sc.left = -880; sc.right = 880; sc.top = 880; sc.bottom = -880;
    sc.near = 100; sc.far = 3600;
    sun.shadow.bias = -0.00045;
    sun.shadow.normalBias = 1.4;
    sun.target.position.copy(CENTER);
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sunLight = sun;

    const moon = new THREE.DirectionalLight('#93ace2', 0.0);
    moon.target.position.copy(CENTER);
    this.scene.add(moon);
    this.scene.add(moon.target);
    this.moonLight = moon;

    this.scene.fog = new THREE.Fog('#c8d8e0', 600, 5600);
  }

  _buildClouds() {
    const rnd = mulberry32(77123);
    const group = new THREE.Group();
    group.name = 'clouds';
    this.cloudMats = [];
    for (let s = 0; s < 4; s++) {
      const mat = new THREE.SpriteMaterial({
        map: cloudTexture(s + 1), transparent: true, depthWrite: false, fog: false,
        color: 0xffffff, opacity: 0.9,
      });
      this.cloudMats.push(mat);
    }
    this.clouds = [];
    for (let i = 0; i < 18; i++) {
      const mat = this.cloudMats[i % 4];
      const sp = new THREE.Sprite(mat);
      const ang = rnd() * TAU;
      const rad = 500 + rnd() * 2300;
      const x = CENTER.x + Math.cos(ang) * rad;
      const z = CENTER.z + Math.sin(ang) * rad;
      const y = 430 + rnd() * 420;
      const sx = 760 + rnd() * 1100, sy = 300 + rnd() * 360;
      sp.position.set(x, y, z);
      sp.scale.set(sx, sy, 1);
      sp.userData = { speed: 4 + rnd() * 9, y };
      sp.renderOrder = -5;
      group.add(sp);
      this.clouds.push(sp);
    }
    this.scene.add(group);
  }

  _buildStars() {
    const rnd = mulberry32(9137);
    const N = 1700;
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const el = (7 + rnd() * 82) * Math.PI / 180;
      const az = rnd() * TAU;
      const R = 5200;
      pos[i * 3] = CENTER.x + Math.sin(az) * Math.cos(el) * R;
      pos[i * 3 + 1] = Math.sin(el) * R;
      pos[i * 3 + 2] = CENTER.z - Math.cos(az) * Math.cos(el) * R;
      const b = 0.55 + rnd() * 0.45;
      col[i * 3] = b * (0.88 + rnd() * 0.12);
      col[i * 3 + 1] = b * (0.92 + rnd() * 0.08);
      col[i * 3 + 2] = b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      size: 2.6, sizeAttenuation: false, map: starTexture(), transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true, fog: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = -4;
    pts.visible = false;
    this.scene.add(pts);
    this.stars = pts;
  }

  _buildMoon() {
    const mat = new THREE.SpriteMaterial({
      map: moonTexture(), transparent: true, depthWrite: false, depthTest: false,
      fog: false, opacity: 0, color: 0xffffff,
    });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(620, 620, 1);
    sp.renderOrder = -3;
    sp.visible = false;
    this.scene.add(sp);
    this.moonSprite = sp;
  }

  setTime(hours) {
    this.hours = ((hours % 24) + 24) % 24;
    this._apply();
  }

  _mix3(out, cN, cG, cD) {
    const w = this._w;
    out.setRGB(
      cN.r * w.n + cG.r * w.g + cD.r * w.d,
      cN.g * w.n + cG.g * w.g + cD.g * w.d,
      cN.b * w.n + cG.b * w.g + cD.b * w.d,
    );
    return out;
  }

  _apply() {
    const h = this.hours;
    const t = (h - SUNRISE) / DAYLEN;
    const elevDeg = 62 * Math.sin(Math.PI * t);
    const elev = elevDeg * Math.PI / 180;
    const bearingDeg = 90 + 180 * t;
    const bearing = bearingDeg * Math.PI / 180;
    const ce = Math.cos(elev), se = Math.sin(elev);
    this.sunDir.set(Math.sin(bearing) * ce, se, -Math.cos(bearing) * ce).normalize();
    const mAz = bearing + Math.PI;
    const mEl = 36 * Math.PI / 180;
    this.moonDir.set(Math.sin(mAz) * Math.cos(mEl), Math.sin(mEl), -Math.cos(mAz) * Math.cos(mEl)).normalize();

    const nightW = 1 - smoothstep(-8, 2, elevDeg);
    const dayW0 = smoothstep(6, 22, elevDeg);
    const wN = nightW;
    const wD = dayW0 * (1 - wN);
    const wG = Math.max(0, 1 - wN - wD);
    const sum = wN + wD + wG || 1;
    this._w = { n: wN / sum, g: wG / sum, d: wD / sum };
    const w = this._w;
    const isAM = t < 0.5;
    const lampNight = 1 - smoothstep(-3, 8, elevDeg);
    this.night = lampNight;
    this.twilight = w.g;
    this.elevDeg = elevDeg;
    if (this.nightDome) {
      this.nightDome.material.uniforms.uOpacity.value = smoothstep(0.2, 0.88, lampNight);
    }

    // --- sky ---
    const skySun = this._tmpSkySun || (this._tmpSkySun = new THREE.Vector3());
    skySun.copy(this.sunDir);
    skySun.y -= 1.05 * smoothstep(0.02, 0.9, w.n);
    if (skySun.y < -0.98) skySun.y = -0.98;
    skySun.normalize();
    const turb = 1.15 * w.n + 5.2 * w.g + 3.4 * w.d;
    const ray = 0.32 * w.n + 2.55 * w.g + 2.7 * w.d;
    const mie = 0.0012 * w.n + 0.0085 * w.g + 0.0028 * w.d;
    const mieG = 0.93 * w.n + 0.86 * w.g + 0.8 * w.d;
    const u = this.sky.material.uniforms;
    u.turbidity.value = turb;
    u.rayleigh.value = ray;
    u.mieCoefficient.value = mie;
    u.mieDirectionalG.value = mieG;
    u.sunPosition.value.copy(skySun);
    const ue = this.envSky.material.uniforms;
    ue.turbidity.value = turb;
    ue.rayleigh.value = ray;
    ue.mieCoefficient.value = mie;
    ue.mieDirectionalG.value = mieG;
    ue.sunPosition.value.copy(skySun);

    // --- fog ---
    const fogGold = isAM ? C.fogGoldAM : C.fogGoldPM;
    this._mix3(this._fogColor || (this._fogColor = new THREE.Color()), C.fogNight, fogGold, C.fogDay);
    const near = 260 * w.n + 340 * w.g + 900 * w.d;
    const far = 3300 * w.n + 4100 * w.g + 7200 * w.d;
    this.scene.fog.color.copy(this._fogColor);
    this.scene.fog.near = near;
    this.scene.fog.far = far;

    // --- lights ---
    const sunStrength = smoothstep(-1.5, 10.5, elevDeg);
    const warmT = smoothstep(2, 27, elevDeg);
    this.sunLight.color.set('#ff9250').lerp(this._tmpA.set('#fff4e2'), warmT);
    this.sunLight.intensity = 3.0 * sunStrength;
    this.sunLight.position.copy(this.sunDir).multiplyScalar(1500).add(CENTER);
    this.sunLight.castShadow = sunStrength > 0.02;

    const moonStrength = 0.5 * (1 - smoothstep(-6, 3, elevDeg));
    this.moonLight.intensity = moonStrength;
    this.moonLight.position.copy(this.moonDir).multiplyScalar(900).add(CENTER);

    const hemi = this.hemi;
    this._mix3(this._tmpB, C.hemiSkyNight, C.hemiSkyGold, C.hemiSkyDay);
    hemi.color.copy(this._tmpB);
    this._mix3(this._tmpB, C.hemiGndNight, C.hemiGndGold, C.hemiGndDay);
    hemi.groundColor.copy(this._tmpB);
    hemi.intensity = 0.3 * w.n + 0.42 * w.g + 0.44 * w.d;

    // --- exposure / env ---
    const exposure = 1.0 * w.n + 0.62 * w.g + 0.5 * w.d;
    this.renderer.toneMappingExposure = exposure;
    this.scene.environmentIntensity = 0.16 * w.n + 0.26 * w.g + 0.26 * w.d;
    if (this.bloomPass) {
      this.bloomPass.strength = 0.5 * w.n + 0.2 * w.g + 0.07 * w.d;
      this.bloomPass.threshold = 0.55 * w.n + 1.6 * w.g + 2.6 * w.d;
      this.bloomPass.radius = 0.55;
    }

    // --- clouds ---
    const cloudCol = this._tmpA.set('#33415f').multiplyScalar(0);
    cloudCol.setRGB(
      (0.24 * 0.2 + 1.0) * 0 + (0.2 * w.n) + 1.0 * w.g + 1.0 * w.d,
      (0.26 * w.n) + (isAM ? 0.83 : 0.71) * w.g + 0.98 * w.d,
      (0.38 * w.n) + (isAM ? 0.76 : 0.57) * w.g + 0.98 * w.d,
    );
    for (const m of this.cloudMats) {
      m.color.copy(cloudCol);
      m.opacity = 0.55 * w.n + 0.95 * w.g + 0.9 * w.d;
    }

    // --- stars & moon ---
    const starOp = smoothstep(0.2, 0.85, w.n) * 0.92;
    this.stars.material.opacity = starOp;
    this.stars.visible = starOp > 0.02;
    const moonOp = smoothstep(0.1, 0.8, w.n);
    this.moonSprite.material.opacity = moonOp;
    this.moonSprite.visible = moonOp > 0.02;
    this.moonSprite.position.copy(this.moonDir).multiplyScalar(4900).add(CENTER);

    // --- water palette ---
    this._mix3(this._waterColor || (this._waterColor = new THREE.Color()), C.waterNight, C.waterGold, C.waterDay);
    this._waterSunColor = this._waterSunColor || new THREE.Color();
    this._waterSunColor.set('#9fb7e6').multiplyScalar(w.n);
    this._tmpA.set('#ffc48c').multiplyScalar(w.g);
    this._waterSunColor.add(this._tmpA);
    this._tmpA.set('#fff3dd').multiplyScalar(w.d);
    this._waterSunColor.add(this._tmpA);
    this._waterLightDir = this._waterLightDir || new THREE.Vector3();
    this._waterLightDir.copy(this.moonDir).multiplyScalar(w.n)
      .addScaledVector(this.sunDir, w.g + w.d).normalize();

    this._envDirty = true;
    for (const fn of this.listeners) fn(this);
  }

  regenerateEnvMap() {
    const old = this.envRT;
    try {
      const rt = this.pmrem.fromScene(this.envScene, 0.02, 1, 3000);
      this.scene.environment = rt.texture;
      this.envRT = rt;
      if (old) old.dispose();
    } catch (e) {
      console.warn('pmrem failed', e);
    }
  }

  update(dt) {
    // water animation
    if (this.water) {
      const uw = this.water.material.uniforms;
      uw.time.value += dt * 0.62;
      uw.sunDirection.value.copy(this._waterLightDir);
      uw.sunColor.value.copy(this._waterSunColor);
      uw.waterColor.value.copy(this._waterColor);
    }
    // clouds drift
    for (const c of this.clouds) {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > CENTER.x + 2900) c.position.x = CENTER.x - 2900;
    }
    // deferred env map rebuild (throttled)
    if (this._envDirty) {
      const now = performance.now();
      if (this._envImmediate || now - this._lastEnvTime > 150) {
        this._envDirty = false;
        this._envImmediate = false;
        this._lastEnvTime = now;
        this.regenerateEnvMap();
      }
    }
  }
}
