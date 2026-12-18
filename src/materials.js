import * as THREE from 'three';

const cache = new Map();

function def(name, color, opts = {}) {
  if (cache.has(name)) return cache.get(name);
  const mat = new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.85, metalness: 0.0 }, opts));
  mat.name = name;
  mat.userData.plain = true;
  cache.set(name, mat);
  return mat;
}

export const M = {
  get stone() { return def('stone', '#cfc3aa', { roughness: 0.92 }); },
  get stoneLight() { return def('stoneLight', '#ded5c2', { roughness: 0.9 }); },
  get stoneDark() { return def('stoneDark', '#8d8474', { roughness: 0.94 }); },
  get stoneWarm() { return def('stoneWarm', '#c9b38c', { roughness: 0.9 }); },
  get concrete() { return def('concrete', '#b3b0a8', { roughness: 0.95 }); },
  get concreteDark() { return def('concreteDark', '#7b7c79', { roughness: 0.95 }); },
  get white() { return def('white', '#efece4', { roughness: 0.78 }); },
  get whiteBright() { return def('whiteBright', '#f8f6ef', { roughness: 0.7 }); },
  get cream() { return def('cream', '#e7dcc6', { roughness: 0.86 }); },
  get yellow() { return def('yellow', '#e5b53b', { roughness: 0.62 }); },
  get yellowDeep() { return def('yellowDeep', '#c8962c', { roughness: 0.7 }); },
  get red() { return def('red', '#a8432f', { roughness: 0.8 }); },
  get redBrick() { return def('redBrick', '#9c4733', { roughness: 0.92 }); },
  get brickLight() { return def('brickLight', '#b8604a', { roughness: 0.92 }); },
  get silver() { return def('silver', '#c9d0d6', { roughness: 0.3, metalness: 0.8, envMapIntensity: 1.15 }); },
  get silverSoft() { return def('silverSoft', '#bdc5cc', { roughness: 0.42, metalness: 0.62, envMapIntensity: 1.0 }); },
  get silverDark() { return def('silverDark', '#8c959d', { roughness: 0.38, metalness: 0.7, envMapIntensity: 1.0 }); },
  get darkMetal() { return def('darkMetal', '#4a5054', { roughness: 0.5, metalness: 0.55 }); },
  get blackMetal() { return def('blackMetal', '#2c3134', { roughness: 0.55, metalness: 0.5 }); },
  get gold() { return def('gold', '#c9a14c', { roughness: 0.32, metalness: 0.82, envMapIntensity: 1.3 }); },
  get bronze() { return def('bronze', '#8a6b3c', { roughness: 0.45, metalness: 0.65 }); },
  get tileDark() { return def('tileDark', '#34504c', { roughness: 0.5, metalness: 0.15, envMapIntensity: 0.7 }); },
  get tileDarkRidge() { return def('tileDarkRidge', '#c8a45a', { roughness: 0.4, metalness: 0.5 }); },
  get wood() { return def('wood', '#9a6c46', { roughness: 0.86 }); },
  get woodDark() { return def('woodDark', '#6f4d33', { roughness: 0.88 }); },
  get solar() { return def('solar', '#14264a', { roughness: 0.22, metalness: 0.45, envMapIntensity: 1.1 }); },
  get greenDark() { return def('greenDark', '#355c3d', { roughness: 0.95 }); },
  get soil() { return def('soil', '#6e5a45', { roughness: 1 }); },
  get waterPool() { return def('waterPool', '#2e6f80', { roughness: 0.12, metalness: 0.25, envMapIntensity: 1.2, transparent: true, opacity: 0.9 }); },
  get bark() { return def('bark', '#6b503b', { roughness: 0.96 }); },
  get trunk() { return def('trunk', '#5d4a3a', { roughness: 0.95 }); },
  get lampPole() { return def('lampPole', '#39403f', { roughness: 0.6, metalness: 0.4 }); },
  get rail() { return def('rail', '#eceae3', { roughness: 0.65 }); },
  get asphaltBridge() { return def('asphaltBridge', '#5d6266', { roughness: 0.95 }); },
  get whiteStone() { return def('whiteStone', '#e9e5db', { roughness: 0.78 }); },
};

export function plainMat(name) {
  return M[name] || M.concrete;
}
