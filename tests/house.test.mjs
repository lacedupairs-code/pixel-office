import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Color, DirectionalLight, PerspectiveCamera, Texture, Vector3 } from 'three';
import { houseOverview, lightHouse, loadHouse, prepareHouse, sealedLoader } from '../office3d/house.mjs';
import { computeSkyLighting } from '../office3d/office-features.mjs';
import { PODS } from '../office3d/track-layout.mjs';

globalThis.self ??= globalThis;
globalThis.document ??= { createElement: () => ({ getContext: () => ({}) }) };
const folder = new URL('../office3d/assets/house/', import.meta.url);
const info = JSON.parse(await readFile(new URL('light.json', folder), 'utf8'));
const glb = await readFile(new URL('house.glb', folder));
const blank = () => ({ name: 'EXT_texture_webp', loadTexture: () => Promise.resolve(new Texture()) });
const model = async () => (await sealedLoader('').register(blank).parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '')).scene;
const light = Object.fromEntries(['floor', 'terrain', 'static', 'probe'].flatMap(k => ['day', 'night'].map(t => [`${k}-${t}`, new Texture()])));
const house = prepareHouse(await model(), info, light);

test('the campus override and bake export never ask for the house, and a failed download falls back', async t => {
  t.mock.method(console, 'warn', () => {});
  let reads = 0; const fail = async () => { reads++; throw new Error('missing file'); };
  for (const query of ['campus=1', 'bake=export']) assert.equal(await loadHouse(new URLSearchParams(query), false, fail), null);
  assert.equal(reads, 0);
  assert.equal(await loadHouse(new URLSearchParams(), false, fail), null);
  assert.equal(reads, 1);
});

test('the shipped model covers the plan and has a screen at every desk', () => {
  for (const id of ['board', 'briefing', 'sign', 'guard']) assert.ok(house.screens.has(id), id);
  const desks = PODS.flatMap(pod => pod.seats);
  assert.ok(desks.length >= 12);
  for (const id of desks) assert.ok(house.screens.has(id), id);
  for (const s of house.screens.values()) assert.equal(s.texture.flipY, false, 'Pictures start at the top left');
  assert.ok(house.turntable && house.water && house.crowd.length);
});

test('incomplete light data or a misplaced building is refused', async () => {
  assert.throws(() => prepareHouse({}, info, { ...light, 'static-night': undefined }), /Incomplete light/);
  assert.throws(() => prepareHouse({}, { ...info, range: {} }, light), /Incomplete light/);
  const moved = await model(); moved.position.x = 60;
  assert.throws(() => prepareHouse(moved, info, light), /does not cover/);
});

function tools() {
  const uniform = names => ({ material: { uniforms: Object.fromEntries(names.map(n => [n, { value: n.endsWith('At') ? new Vector3() : new Color() }])) } });
  Object.assign(house, { sky: uniform(['low', 'high', 'sunward', 'sunAt']), pool: { mirror: uniform(['deep', 'haze', 'sunAt', 'sunColor']) } });
  return { scene: { fog: { color: new Color() } }, renderer: {}, sun: new DirectionalLight(), bloom: {} };
}
test('repeated clock updates never drift, and night turns the lamps up', () => {
  const kit = tools(), sample = (night, sky) => { lightHouse(house, kit, night, sky); return { sun: kit.sun.intensity, at: kit.sun.position.toArray(), lamp: house.lamp.value, glow: house.glows[0].emissiveIntensity, fog: kit.scene.fog.color.toArray(), exposure: kit.renderer.toneMappingExposure }; };
  const day = sample(false), dusk = sample(false, computeSkyLighting(new Date(2026, 11, 14, 17, 30))), night = sample(true);
  assert.ok(day.sun > night.sun && day.glow < night.glow && day.lamp === 0 && night.lamp === 1);
  assert.deepEqual(sample(false, computeSkyLighting(new Date(2026, 11, 14, 17, 30))), dusk);
  assert.deepEqual(sample(false), day);
  for (let minute = 0; minute < 1440; minute += 30) assert.ok(sample(false, computeSkyLighting(new Date(2026, 11, 14, 0, minute))).at[1] > 10, `sun below the roof at ${minute}`);
});

test('the overview frames the whole track on wide, square and phone screens', () => {
  for (const aspect of [16 / 9, 1.2, 390 / 500, 320 / 420]) {
    const camera = new PerspectiveCamera(32, aspect, .1, 500), { pos, target } = houseOverview(aspect, camera.fov);
    camera.position.copy(pos); camera.lookAt(target); camera.updateMatrixWorld();
    for (let a = 0; a < 360; a += 15) {
      const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180), p = new Vector3((c > 0 ? 24 : 12) + 11.9 * c, 0, 12 + 11.9 * s).project(camera);
      assert.ok(Math.abs(p.x) < .97 && Math.abs(p.y) < .97, `${aspect} ${a}`);
    }
  }
});
