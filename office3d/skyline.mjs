import { BackSide, Box3, Color, Fog, LoadingManager, MathUtils, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { W, D } from './campus-layout.mjs';

// Keep one stable cache key per export, including across Day/Night changes.
const url = '/office/assets/skyline.glb?v=20261214';
const { lerp } = MathUtils;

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
  const glass = new Set(), coves = new Set();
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
        m.opacity = MathUtils.clamp(m.opacity, .11, .16);
        m.depthWrite = false;
        m.roughness = .1;
        m.metalness = .12;
        glass.add(m);
      }
      if (!city.has(node)) {
        // Improve grazing-angle texture detail without changing the loader's color spaces.
        for (const map of [m.map, m.normalMap]) if (map) map.anisotropy = 4;
        if (m.name === 'American walnut' || m.name === 'Bush hammered basalt') {
          m.roughness = m.name === 'American walnut' ? .33 : .62;
          // Closed planks and slabs can cast from the back face without self-shadowing.
          m.shadowSide = BackSide;
        }
        if (m.name === 'Champagne') m.roughness = .23;
        if (m.name === 'Nickel') m.roughness = .28;
        if (m.name === 'Opal') m.emissiveIntensity = 1.35;
        if (m.name === 'Cove' && m.emissive) {
          // Keep the exported warm tint but limit reflected sunlight on the strip.
          m.color.copy(m.emissive).multiplyScalar(.2);
          coves.add(m);
        }
        if (m.name === 'BeaconIce' || m.name === 'BeaconGold') beacons.add(m);
      }
      if (city.has(node) && /^Night[0-3]$/.test(m.name) && m.emissive && !cityWindows.has(m)) {
        const tint = new Color(windowTints[m.name.at(-1)]);
        cityWindows.set(m, {
          base: m.color.clone(), emission: m.emissive.clone(),
          dusk: m.emissive.clone().multiply(tint),
        });
      }
    }
    node.castShadow = node.receiveShadow = !city.has(node) && !materials.some(m => m.transparent || m.transmission > 0);
    // GTAO replaces all materials with opaque normals. Omit the distant city and
    // transparent panes so the floor and furniture behind glass still get contact shadows.
    if (city.has(node) || materials.every(m => glass.has(m))) node.layers.set(1);
  });
  // Allow the slab overhang and entrance bridge. Never rescale or recenter the artist's pivot.
  if (!hasCity || !hasInterior || floor.min.x > 1 || floor.min.z > 1 || floor.max.x < W - 1 || floor.max.z < D - 1 ||
      floor.min.x < -W || floor.min.z < -D || floor.max.x > W * 2 || floor.max.z > D * 2) {
    throw new Error('Skyline does not cover the campus-8 floor');
  }
  return { root, orrery, beacons, coves, glass, cityWindows };
}

export function configureSkylineLighting({ scene, camera, gtao, sun, bounceLights }) {
  scene.background = new Color();
  scene.fog = new Fog(0, 20, 100);
  gtao.camera = camera.clone();
  camera.layers.enable(1);
  gtao.updateGtaoMaterial({ radius: .48, thickness: .46, distanceExponent: 1.65, scale: 1.4 });
  gtao.updatePdMaterial({ radius: 4 });
  gtao.blendIntensity = .9;

  // Fit the floor diagonal and bridge throughout the sun's arc. Spend the same
  // shadow texels on a smaller area and update once per frame, never again for AO.
  Object.assign(sun.shadow.camera, { left: -21, right: 21, bottom: -21, top: 21, near: 1, far: 66 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.autoUpdate = false;
  // The hologram already has a local light. Reuse its broad panel over the desks.
  const desks = bounceLights[0];
  desks.position.set(18, 4.2, 7.8);
  desks.width = 9;
  desks.lookAt(18, 1, 4);
}

// lamp is continuous for AUTO SKY and exactly 0/1 for the manual settings.
// All values are absolute so repeated clock updates cannot compound exposure or tints.
export function lightSkyline(skyline, { scene, renderer, sun, hemi, bloom, bounceLights, skylineLights }, night, sky) {
  const lamp = sky?.lampIntensity ?? Number(night);
  const twilight = 1 - Math.abs(2 * lamp - 1);
  if (sky) sun.position.fromArray(sky.sunPos);
  else sun.position.set(-8, 26, 3);
  sun.color.set('#fff8ee').lerp(new Color('#b3ccff'), lamp);
  if (sky) sun.color.lerp(new Color(sky.sunColor), .85 * twilight);
  sun.intensity = sky ? 1.25 * sky.sunIntensity + .38 * lamp : lerp(3.35, .82, lamp);
  hemi.color.set('#e0eeff').lerp(new Color('#b4caff'), lamp);
  hemi.groundColor.set('#c8a686').lerp(new Color('#b18c79'), lamp);
  hemi.intensity = lerp(1.05, .72, lamp);
  scene.environmentIntensity = lerp(.44, .28, lamp);
  scene.background.set('#a4bfd6').lerp(new Color('#1c2c48'), lamp);
  if (sky) scene.background.lerp(new Color(sky.skyBg), .6 * twilight);
  scene.fog.color.copy(scene.background);
  skyline.hazeDepth = lerp(92, 64, lamp);

  // The half-float composer stays linear. OutputPass applies ACES and sRGB once.
  renderer.toneMappingExposure = lerp(1.06, 1.16, lamp);
  bloom.strength = lerp(.055, .095, lamp);
  bloom.threshold = lerp(1.65, 1.25, lamp);
  bloom.radius = .22;
  for (const light of bounceLights) light.intensity = lerp(.52, 1.05, lamp);
  for (const { light, day, night } of skylineLights) light.intensity = lerp(day, night, lamp);
  for (const m of skyline.glass) {
    // Three uses scene.environmentIntensity unless a material binds its own map.
    m.envMap = scene.environment;
    m.envMapIntensity = lerp(1.15, .76, lamp);
  }
  for (const m of skyline.beacons) m.emissiveIntensity = lerp(1.45, 1.95, lamp);
  for (const m of skyline.coves) m.emissiveIntensity = lerp(.38, 1.25, lamp);
  for (const [m, { base, emission, dusk }] of skyline.cityWindows) {
    m.color.copy(base).multiplyScalar(lerp(.28, .48, lamp));
    m.emissive.copy(emission).lerp(dusk, .45 * lamp);
    m.emissiveIntensity = lerp(.045, .85, lamp);
  }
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
