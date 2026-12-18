import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { flatGeoFromPoly, mergeGeos } from './utils.js';
import { getGroundMat } from './textures.js';

function addPolyLayer(group, polys, mat, y, opts = {}) {
  const geos = [];
  for (const poly of polys) {
    if (!poly || !poly.o || poly.o.length < 3) continue;
    let g;
    try {
      g = flatGeoFromPoly(poly, y, 0);
      if (!g.attributes.position.count) continue;
      geos.push(g);
    } catch (e) {
      console.warn('poly geometry failed', e);
    }
  }
  if (!geos.length) return null;
  const merged = opts.merge === false ? null : mergeGeos(geos);
  if (merged) {
    const mesh = new THREE.Mesh(merged, mat);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    return mesh;
  }
  const gWrap = new THREE.Group();
  for (const g of geos) {
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    gWrap.add(m);
  }
  group.add(gWrap);
  return gWrap;
}

export async function buildGround(scene, data) {
  const group = new THREE.Group();
  group.name = 'ground';
  const meta = document_from_meta(data);

  addPolyLayer(group, data.grounds.base, getGroundMat('base'), 0.05);
  addPolyLayer(group, data.grounds.campus, getGroundMat('campus'), 0.068);
  addPolyLayer(group, data.grounds.banks, getGroundMat('bank'), 0.034);

  // green overlays (forest floor / parks / lawns)
  const forestMat = getGroundMat('forest');
  const parkMat = getGroundMat('park');
  for (const g of data.greens || []) {
    const mat = g.kind === 'forest' ? forestMat : parkMat;
    addPolyLayer(group, g.polys, mat, g.kind === 'forest' ? 0.082 : 0.078);
  }

  // far terrain apron so the horizon never shows a void
  const farGeo = new THREE.CircleGeometry(9600, 72);
  farGeo.rotateX(-Math.PI / 2);
  const farMat = new THREE.MeshStandardMaterial({ color: '#7f8a74', roughness: 1, metalness: 0 });
  const far = new THREE.Mesh(farGeo, farMat);
  far.position.y = -0.35;
  far.receiveShadow = true;
  far.matrixAutoUpdate = false;
  far.updateMatrix();
  group.add(far);

  scene.add(group);

  // planar-reflection lake & rivers
  const texLoader = new THREE.TextureLoader();
  const waterNormals = await texLoader.loadAsync('./textures/waternormals.jpg');
  waterNormals.wrapS = waterNormals.wrapT = THREE.RepeatWrapping;
  const w = meta.xMax - meta.xMin;
  const d = meta.zMax - meta.zMin;
  const cx = (meta.xMin + meta.xMax) / 2;
  const cz = (meta.zMin + meta.zMax) / 2;
  const waterGeo = new THREE.PlaneGeometry(w + 4, d + 4);
  const water = new Water(waterGeo, {
    textureWidth: 2048,
    textureHeight: 2048,
    waterNormals,
    sunDirection: new THREE.Vector3(0.3, 0.8, 0.3).normalize(),
    sunColor: 0xfff2d8,
    waterColor: 0x173f45,
    distortionScale: 2.3,
    fog: true,
    alpha: 1.0,
  });
  water.rotation.x = -Math.PI / 2;
  water.position.set(cx, 0.0, cz);
  water.receiveShadow = false;
  water.material.uniforms.size.value = 5.5;
  water.material.uniforms.waterColor.value = new THREE.Color(0x1b4a4d);
  water.material.fragmentShader = water.material.fragmentShader
    .replace('reflectionSample * 0.9 + reflectionSample * specularLight', 'reflectionSample * 0.42 + reflectionSample * specularLight');
  water.renderOrder = 1;
  water.name = 'water';
  scene.add(water);

  // subtle depth gradient: add a huge tinted plane just under the water for miles of area
  return { group, water, waterNormals };
}

function document_from_meta(data) {
  return data.meta.world;
}
