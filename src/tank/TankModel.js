import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

let cachedGltfScene = null;

const SCALE = 7.4;
const Y_OFFSET = 0.007 * SCALE;
const TURRET_NAMES = new Set(['TURRET', 'amor_02', 'armor', 'stowage_basket']);
const BARREL_NAMES = new Set(['BARREL01', 'shield']);

export async function preloadTankModel(url = './models/cm11.glb') {
  if (cachedGltfScene) return cachedGltfScene;
  try {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);
    cachedGltfScene = gltf.scene;
    return cachedGltfScene;
  } catch (err) {
    console.warn('[TankModel] GLB load failed, using procedural fallback:', err);
    return null;
  }
}

/**
 * Adds flush animated 3D track tread cleats tightly fitted to the CM-11 GLB track envelope
 * (no detached floating side wheel hubs).
 */
function attachAnimatedTracks(root) {
  const cleatGeo = new THREE.BoxGeometry(0.58, 0.055, 0.20);
  const cleatMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1a, roughness: 0.9, metalness: 0.4 });

  const zMin = -2.95;
  const zMax = 2.88;
  const straightLen = zMax - zMin;
  const radius = 0.42;
  const arcLen = Math.PI * radius;
  const perimeter = straightLen * 2 + arcLen * 2;
  const yCenter = 0.48;
  const numCleats = 26;

  const sides = [-1, 1].map((side) => {
    const xPos = side * 1.48;
    const cleats = [];
    for (let i = 0; i < numCleats; i++) {
      const m = new THREE.Mesh(cleatGeo, cleatMat);
      root.add(m);
      cleats.push(m);
    }
    return { side, xPos, cleats, phase: 0 };
  });

  function placeLoop(sideObj) {
    const { xPos, cleats, phase } = sideObj;
    for (let i = 0; i < cleats.length; i++) {
      let s = ((i / cleats.length) * perimeter + phase) % perimeter;
      if (s < 0) s += perimeter;
      const m = cleats[i];
      if (s < straightLen) {
        m.position.set(xPos, yCenter - radius, zMin + s);
        m.rotation.set(0, 0, 0);
      } else if (s < straightLen + arcLen) {
        const a = ((s - straightLen) / arcLen) * Math.PI;
        m.position.set(xPos, yCenter - Math.cos(a) * radius, zMax + Math.sin(a) * radius);
        m.rotation.set(-a, 0, 0);
      } else if (s < straightLen * 2 + arcLen) {
        const d = s - straightLen - arcLen;
        m.position.set(xPos, yCenter + radius, zMax - d);
        m.rotation.set(0, 0, 0);
      } else {
        const a = ((s - straightLen * 2 - arcLen) / arcLen) * Math.PI;
        m.position.set(xPos, yCenter + Math.cos(a) * radius, zMin - Math.sin(a) * radius);
        m.rotation.set(a, 0, 0);
      }
    }
  }

  for (const s of sides) placeLoop(s);

  return function animateTracks(dt, leftSpeedMs, rightSpeedMs) {
    const v = [leftSpeedMs, rightSpeedMs];
    for (let idx = 0; idx < 2; idx++) {
      const s = sides[idx];
      const spd = v[idx];
      if (Math.abs(spd) < 0.01) continue;
      s.phase += spd * dt;
      placeLoop(s);
    }
  };
}

function buildFromGltf(tintHex = null) {
  const src = cachedGltfScene.clone(true);
  const root = new THREE.Group();

  const hull = new THREE.Group();
  hull.position.set(0, Y_OFFSET, 0);
  hull.rotation.y = Math.PI / 2;
  hull.scale.setScalar(SCALE);
  root.add(hull);

  const tx = 0;
  const ty = 0.21 * SCALE + Y_OFFSET;
  const tz = -0.03 * SCALE;
  const turret = new THREE.Group();
  turret.position.set(tx, ty, tz);
  root.add(turret);

  const turretInner = new THREE.Group();
  turretInner.position.set(-tx, -ty + Y_OFFSET, -tz);
  turretInner.rotation.y = Math.PI / 2;
  turretInner.scale.setScalar(SCALE);
  turret.add(turretInner);

  const bx = 0.004 * SCALE;
  const by = 0.268 * SCALE + Y_OFFSET;
  const bz = -0.243 * SCALE;
  const barrelPivot = new THREE.Group();
  barrelPivot.position.set(bx - tx, by - ty, bz - tz);
  turret.add(barrelPivot);

  const barrelInner = new THREE.Group();
  barrelInner.position.set(-bx, -by + Y_OFFSET, -bz);
  barrelInner.rotation.y = Math.PI / 2;
  barrelInner.scale.setScalar(SCALE);
  barrelPivot.add(barrelInner);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0, -4.08);
  barrelPivot.add(muzzlePoint);

  const tintColor = tintHex ? new THREE.Color(tintHex) : null;
  const children = [...src.children];
  for (const child of children) {
    child.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.material) {
          const mat = obj.material.clone();
          if ('roughness' in mat) mat.roughness = Math.max(0.55, mat.roughness ?? 0.72);
          if ('metalness' in mat) mat.metalness = Math.min(0.35, mat.metalness ?? 0.2);
          if (tintColor && mat.color) mat.color.lerp(tintColor, 0.42);
          obj.material = mat;
        }
      }
    });

    if (BARREL_NAMES.has(child.name)) {
      barrelInner.add(child);
    } else if (TURRET_NAMES.has(child.name)) {
      turretInner.add(child);
    } else {
      hull.add(child);
    }
  }

  const animateTracks = attachAnimatedTracks(root);

  return {
    root,
    hull,
    turret,
    barrelPivot,
    barrel: barrelInner,
    muzzlePoint,
    animateTracks,
  };
}

function buildProceduralFallback(bodyHex = 0x4b5838, accentHex = 0x3b462b) {
  const root = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color: bodyHex, roughness: 0.75, metalness: 0.15 });
  const turretMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.72, metalness: 0.18 });
  const trackMat = new THREE.MeshStandardMaterial({ color: 0x262825, roughness: 0.9, metalness: 0.25 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e201d, roughness: 0.65, metalness: 0.35 });

  const hull = new THREE.Group();
  root.add(hull);
  const hullBox = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.95, 6.4), hullMat);
  hullBox.position.set(0, 1.05, 0);
  hullBox.castShadow = true;
  hull.add(hullBox);

  for (const side of [-1, 1]) {
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.92, 6.9), trackMat);
    belt.position.set(side * 1.78, 0.48, 0);
    belt.castShadow = true;
    hull.add(belt);
  }

  const turret = new THREE.Group();
  turret.position.set(0, 1.56, -0.2);
  root.add(turret);
  const turretMain = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.82, 3.3), turretMat);
  turretMain.position.set(0, 0.42, 0);
  turretMain.castShadow = true;
  turret.add(turretMain);

  const barrelPivot = new THREE.Group();
  barrelPivot.position.set(0, 0.44, -1.65);
  turret.add(barrelPivot);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.12, 5.2, 10), darkMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0, -2.6);
  barrelPivot.add(barrel);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0, -5.3);
  barrelPivot.add(muzzlePoint);

  const animateTracks = attachAnimatedTracks(root);

  return { root, hull, turret, barrelPivot, barrel, muzzlePoint, animateTracks };
}

export function createTankModel(bodyHex = 0x4b5838, accentHex = 0x3b462b) {
  if (cachedGltfScene) {
    const isDefaultPlayer = bodyHex === 0x4b5838;
    return buildFromGltf(isDefaultPlayer ? null : bodyHex);
  }
  return buildProceduralFallback(bodyHex, accentHex);
}
