import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, DirectionalLight, HemisphereLight, Layers, Matrix4, MeshStandardMaterial,
  PerspectiveCamera, RectAreaLight, Scene, Texture, Vector3 } from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { configureSkylineLighting, lightSkyline, loadSkyline, prepareSkyline, skylineOverview } from '../office3d/skyline.mjs';
import { computeSkyLighting } from '../office3d/office-features.mjs';
import { LAYOUT, SEATS, WORKSTATIONS, DOORS, ENTRANCE, blocked, canStep } from '../office3d/campus-layout.mjs';

test('campus-8 seats and collision cells are registered without rendering furniture', () => {
  assert.equal(LAYOUT, 'campus-8');
  assert.equal(Object.keys(SEATS).length, 45);
  assert.equal(WORKSTATIONS.length, 15);
  assert.deepEqual(SEATS.pod10.cell, [14, 8]);
  assert.deepEqual(SEATS.bot4.cell, [22, 5]);
  assert.equal(SEATS.lounge0.kind, 'sofa');
  assert.equal(SEATS.lounge7.kind, 'stand');
  assert.equal(SEATS.jarvis.face, 'down');
  for (const [id, { cell: [x, z] }] of Object.entries(SEATS)) assert.equal(blocked[z][x], false, id);
  for (const [x, z, id] of WORKSTATIONS) {
    assert.ok(blocked[z][x]);
    assert.equal(SEATS[id].x, x + .5);
    assert.ok(Math.abs(SEATS[id].z - (z + 1.34)) < 1e-8);
    assert.equal(SEATS[id].face, 'up');
  }
  for (const [x, z] of [[7, 4], [1, 11], [14, 11], [15, 15], [23, 14], [3, 21], [21, 20]]) {
    assert.ok(blocked[z][x], `occupied ${x},${z}`);
  }
  assert.ok(!blocked[ENTRANCE.z][ENTRANCE.x]);
  assert.equal(DOORS.length, 14);
  for (const [x, z, nx, nz] of DOORS) {
    assert.ok(canStep(x, z, nx, nz));
    assert.ok(canStep(nx, nz, x, z));
  }
  assert.ok(!canStep(20, 12, 21, 12));
  assert.ok(!canStep(9, 4, 10, 4));
});

test('campus override and bake export skip the GLB, errors and empty scenes fall back', async () => {
  let reads = 0;
  const fail = async () => { reads++; throw new Error('missing file'); };
  for (const query of ['campus=1', 'bake=export']) {
    assert.equal(await loadSkyline(new URLSearchParams(query), fail), null);
  }
  assert.equal(reads, 0);
  assert.equal(await loadSkyline(new URLSearchParams(), fail), null);
  assert.equal(reads, 1);
  assert.equal(await loadSkyline(new URLSearchParams(), async () => ({ scene: metadata([]) })), null);
});

// Only the decoded node metadata used by validation. No geometry or asset files.
function metadata(nodes) {
  return { updateMatrixWorld() {}, traverseVisible(visit) { nodes.forEach(visit); } };
}
function meshInfo(name, material, min, max) {
  return {
    isMesh: true, name, material, matrixWorld: new Matrix4(), layers: new Layers(),
    geometry: { attributes: { position: { count: 3 } }, boundingBox: new Box3(new Vector3(...min), new Vector3(...max)) },
  };
}

test('city bounds cannot validate a misplaced office, mixed glass and city children never cast shadows', async () => {
  const city = { name: 'CityWest' };
  const tower = meshInfo('Tower', {}, [-100, -60, -110], [80, 65, 120]);
  tower.parent = city;
  const floor = meshInfo('Oak', {}, [0, -.2, 0], [26, 0, 24]);
  assert.throws(() => prepareSkyline(metadata([city, tower, floor])), /floor/);
  const crystal = { name: 'Crystal', opacity: 1, isMeshPhysicalMaterial: true, transmission: 1 };
  const pane = meshInfo('Windows', [crystal, {}], [0, 0, 0], [26, 3, .1]);
  const ice = { name: 'BeaconIce' }, gold = { name: 'BeaconGold' };
  const fixture = meshInfo('Lights', [ice, gold, ice], [2, 2, 2], [3, 3, 3]);
  const pivot = { name: 'Orrery' };
  const scene = metadata([city, tower, floor, pane, fixture, pivot]);
  const loaded = await loadSkyline(new URLSearchParams(), async () => ({ scene }));
  assert.equal(loaded.root, scene);
  assert.equal(loaded.orrery, pivot);
  assert.deepEqual([...loaded.beacons], [ice, gold]);
  assert.ok(floor.castShadow && floor.receiveShadow);
  assert.equal(tower.castShadow, false);
  assert.equal(pane.castShadow, false);
  assert.equal(crystal.depthWrite, false);
  assert.equal(crystal.transmission, 0);
  floor.matrixWorld.makeTranslation(0, 0, -50);
  assert.throws(() => prepareSkyline(scene), /floor/);
  floor.matrixWorld.identity();
  floor.geometry.boundingBox.max.x = NaN;
  assert.throws(() => prepareSkyline(scene), /bounds/);
  assert.throws(() => prepareSkyline(metadata([{ isCamera: true }])), /static/);
});

function lighting() {
  const scene = new Scene(), camera = new PerspectiveCamera(), sun = new DirectionalLight();
  scene.environment = new Texture();
  sun.target.position.set(13, 0, 12);
  sun.target.updateMatrixWorld();
  const lights = { scene, camera, sun, hemi: new HemisphereLight(), renderer: {}, bloom: {},
    gtao: new GTAOPass(scene, camera, 1, 1), bounceLights: [new RectAreaLight()], skylineLights: [] };
  configureSkylineLighting(lights);
  return lights;
}

test('glass and City children are visible through the main camera but excluded from contact shadows', () => {
  const { camera, gtao } = lighting();
  const city = { name: 'CityEast' };
  const tower = meshInfo('Tower', {}, [32, -80, 5], [35, 12, 20]);
  tower.parent = city;
  const pane = meshInfo('Wall', new MeshStandardMaterial({ name: 'Crystal' }), [0, 0, 0], [26, 3, .1]);
  const wood = new MeshStandardMaterial({ name: 'American walnut', map: new Texture(), normalMap: new Texture() });
  const floor = meshInfo('Floor', wood, [0, -.2, 0], [26, 0, 24]);
  prepareSkyline(metadata([city, tower, pane, floor]));
  for (const node of [tower, pane, floor]) {
    assert(camera.layers.test(node.layers));
    assert.equal(gtao.camera.layers.test(node.layers), node === floor);
    assert.equal(node.castShadow, node === floor);
  }
  assert(wood.map.anisotropy > 1 && wood.map.anisotropy === wood.normalMap.anisotropy);
});

test('AUTO SKY interpolates the same fixtures without tint drift or dimming the whole room at night', () => {
  const lights = lighting();
  const material = name => new MeshStandardMaterial({ name, emissive: '#ffc980' });
  const glass = material('Crystal'), cove = material('Cove'), beacon = material('BeaconGold'), opal = material('Opal');
  const warm = cove.emissive.clone();
  opal.emissiveIntensity = 3;
  const window = material('Night2'), interior = material('Night2');
  const skyline = prepareSkyline(metadata([
    meshInfo('CityNorth', [window, window], [40, -50, 0], [50, 10, 16]),
    meshInfo('Floor', {}, [0, -.2, 0], [26, 0, 24]),
    meshInfo('Office', [glass, cove, cove, beacon, interior, opal], [1, 0, 1], [25, 3, 23]),
  ]));
  assert.equal(skyline.coves.size, 1);
  assert(cove.emissive.equals(warm) && cove.color.r < warm.r);
  assert(opal.emissiveIntensity > 0 && opal.emissiveIntensity < 3);
  assert.equal(skyline.cityWindows.size, 1);
  const sample = (night, sky) => {
    lightSkyline(skyline, lights, night, sky);
    assert.equal(glass.envMap, lights.scene.environment);
    assert(glass.envMapIntensity > lights.scene.environmentIntensity);
    assert(lights.bloom.threshold > 1 && lights.bloom.strength < .15);
    return { key: lights.sun.intensity, panel: lights.bounceLights[0].intensity, haze: skyline.hazeDepth,
      exposure: lights.renderer.toneMappingExposure, cove: cove.emissiveIntensity, window: window.emissiveIntensity,
      tint: window.emissive.toArray(), base: window.color.toArray() };
  };
  const day = sample(false);
  const sky = computeSkyLighting(new Date(2026, 11, 14, 18, 30));
  const dusk = sample(false, sky);
  assert.deepEqual(lights.sun.position.toArray(), sky.sunPos);
  assert.deepEqual(sample(true, sky), dusk);
  const night = sample(true);
  for (const key of ['cove', 'window', 'panel']) assert(day[key] < dusk[key] && dusk[key] < night[key]);
  assert(night.key < dusk.key && dusk.key < day.key && night.haze < day.haze);
  assert(night.exposure >= day.exposure && lights.hemi.intensity > .5);
  assert(cove.emissive.r > cove.emissive.b && night.cove < beacon.emissiveIntensity);
  assert.equal(interior.emissiveIntensity, 1);
  assert.deepEqual(sample(false), day);
});

test('the tighter shadow map covers the full floor and bridge throughout the solar arc', () => {
  const { sun } = lighting();
  for (let minute = 0; minute < 1440; minute += 15) {
    sun.position.fromArray(computeSkyLighting(new Date(2026, 11, 14, 0, minute)).sunPos);
    sun.updateMatrixWorld();
    sun.shadow.updateMatrices(sun);
    for (const [x, z] of [[0, 0], [26, 0], [26, 24], [0, 24], [29.3, 21.5]]) {
      for (const y of [0, 5.6]) {
        const p = new Vector3(x, y, z).project(sun.shadow.camera);
        assert(p.toArray().every(v => Math.abs(v) < 1), `shadow clipping at minute ${minute}`);
      }
    }
  }
});

test('desktop and phone overview project the full floor and entry bridge inside the frame', () => {
  for (const aspect of [16 / 9, 1.2, 390 / 844, 320 / 700]) {
    const camera = new PerspectiveCamera(32, aspect, .1, 500);
    const { pos, target } = skylineOverview(aspect, camera.fov);
    assert.deepEqual(target.toArray(), [13, 0, 12]);
    assert.ok(pos.x > target.x && pos.y > 0 && pos.z > target.z);
    camera.position.copy(pos);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    for (const [x, z] of [[0, 0], [26, 0], [26, 24], [0, 24], [28.5, 20.5]]) {
      for (const y of [0, 3.5]) {
        const projected = new Vector3(x, y, z).project(camera);
        assert.ok(Math.abs(projected.x) < .95 && Math.abs(projected.y) < .95 && Math.abs(projected.z) < 1);
      }
    }
  }
});
