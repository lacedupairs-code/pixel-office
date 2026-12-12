import { Box3, Color, LoadingManager, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { W, D } from './campus-layout.mjs';

const url = '/office/assets/skyline.glb';

function readSkyline() {
  // This export is self-contained. Never follow asset references to other hosts.
  const manager = new LoadingManager();
  manager.setURLModifier(path => {
    if (path === url || /^(blob:|data:)/.test(path)) return path;
    throw new Error('Expected an embedded skyline resource');
  });
  return new GLTFLoader(manager).loadAsync(url);
}

export async function loadSkyline(query, read = readSkyline) {
  if (query.get('campus') === '1' || query.get('bake') === 'export') return null;
  try {
    const { scene } = await read();
    return prepareSkyline(scene);
  } catch (error) {
    console.warn('Skyline unavailable, using the 3D campus.', error);
    return null;
  }
}

// Work on the detached scene. City towers can extend far beyond the playable floor.
export function prepareSkyline(root) {
  const floor = new Box3(), bounds = new Box3();
  const city = new Set(), beacons = new Set(), cityWindows = new Map();
  const windowTints = ['#ffbd85', '#a1ceff', '#ffe5ae', '#7bcfff'];
  let orrery, hasCity = false, hasInterior = false;
  root.updateMatrixWorld(true);
  root.traverseVisible(node => {
    if (node.isLight || node.isCamera || node.isSkinnedMesh || node.isSprite || node.isPoints || node.isLine) {
      throw new Error('Expected static office meshes');
    }
    if (node.name === 'Orrery') orrery = node;
    if (node.name.startsWith('City') || node.geometry?.name?.startsWith('City') || city.has(node.parent)) city.add(node);
    if (!node.isMesh) return;

    const g = node.geometry;
    if (!(g.attributes.position?.count >= 3)) throw new Error('Missing mesh positions');
    if (!g.boundingBox) g.computeBoundingBox();
    bounds.copy(g.boundingBox).applyMatrix4(node.matrixWorld);
    if (bounds.isEmpty() || ![...bounds.min, ...bounds.max].every(Number.isFinite)) throw new Error('Invalid mesh bounds');
    if (city.has(node)) hasCity = true;
    else {
      if (bounds.min.y <= .25 && bounds.max.y >= -.5) floor.union(bounds);
      if (bounds.max.y >= 1 && bounds.min.y < 5 && bounds.max.x > 0 && bounds.min.x < W &&
          bounds.max.z > 0 && bounds.min.z < D) hasInterior = true;
    }

    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const m of materials) {
      if (m.name === 'Crystal') {
        // Avoid another scene render for refractive panes; keep the environment highlights.
        if (m.isMeshPhysicalMaterial) m.transmission = 0;
        m.transparent = true;
        m.opacity = Math.min(m.opacity, .2);
        m.depthWrite = false;
        m.roughness = .09;
      }
      if (m.name === 'BeaconIce' || m.name === 'BeaconGold') beacons.add(m);
      if (city.has(node) && /^Night[0-3]$/.test(m.name) && m.emissive && !cityWindows.has(m)) {
        const tint = new Color(windowTints[m.name.at(-1)]);
        cityWindows.set(m, {
          base: m.color.clone(), emission: m.emissive.clone(),
          dusk: m.emissive.clone().multiply(tint),
        });
      }
    }
    node.castShadow = node.receiveShadow = !city.has(node) && !materials.some(m => m.transparent || m.transmission > 0);
  });
  // Allow the slab overhang and entrance bridge. Never rescale or recenter the artist's pivot.
  if (!hasCity || !hasInterior || floor.min.x > 1 || floor.min.z > 1 || floor.max.x < W - 1 || floor.max.z < D - 1 ||
      floor.min.x < -W || floor.min.z < -D || floor.max.x > W * 2 || floor.max.z > D * 2) {
    throw new Error('Skyline does not cover the campus-8 floor');
  }
  return { root, orrery, beacons, cityWindows };
}

// Fit a perspective camera by projecting the cutaway corners onto the camera basis.
// Use the playable floor and bridge, independent of the extent of the surrounding city.
export function skylineOverview(aspect, fov) {
  const target = new Vector3(W / 2, 0, D / 2);
  const eye = new Vector3(.76, .98, 1).normalize();
  const right = new Vector3(eye.z, 0, -eye.x).normalize();
  const up = new Vector3().crossVectors(eye, right);
  const halfHeight = Math.tan(fov * Math.PI / 360) * .94;
  let distance = 0;
  for (const [x, z] of [[0, 0], [W, 0], [0, D], [W, D], [29, 21]]) {
    for (const y of [0, 3.5]) {
      const p = new Vector3(x, y, z).sub(target);
      const span = Math.max(Math.abs(p.dot(right)) / aspect, Math.abs(p.dot(up)));
      distance = Math.max(distance, p.dot(eye) + span / halfHeight);
    }
  }
  return { target, pos: target.clone().addScaledVector(eye, distance) };
}
