import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AnimationClip, Texture, Vector3 } from 'three';
import { sealedLoader } from '../office3d/house.mjs';
import { checkPerson, disposePerson, preparePeople } from '../office3d/people.mjs';
import { CREW_LIMBS, UAL_TO_CREW } from '../office3d/retarget.js';

const looks = ['jarvis', 'build', 'lead', 'part1', 'part2', 'part3', 'guard', 'photo', 'shipper',
  'courier', 'janitor', 'hermes', 'openclaw', 'cortex', 'zero', 'chief', 'scout', 'ollama'];
const clips = ['Idle_Loop', 'Walk_Loop', 'Sitting_Idle_Loop'];
globalThis.self ??= globalThis;
globalThis.ProgressEvent ??= class { constructor(type, more) { Object.assign(this, { type }, more); } };
// Node has no image decoder: every picture becomes an empty texture.
const blank = () => ({ name: 'EXT_texture_webp', loadTexture: () => Promise.resolve(new Texture()) });
async function parse(path) {
  const file = await readFile(new URL(`../office3d/assets/${path}`, import.meta.url));
  return sealedLoader('').register(blank).parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
}
const person = async look => (await parse(`people/${look}.glb`)).scene;
// The animation library is one JSON file with its data inside.
const library = await (async () => {
  const text = await readFile(new URL('../office3d/assets/characters/AnimationLibrary_Godot_Standard.gltf', import.meta.url), 'utf8');
  const json = JSON.parse(text), folder = new URL('../office3d/assets/characters/', import.meta.url);
  for (const buffer of json.buffers) if (!buffer.uri.startsWith('data:')) buffer.uri = `data:application/octet-stream;base64,${(await readFile(new URL(buffer.uri, folder))).toString('base64')}`;
  delete json.images; delete json.textures; delete json.samplers;
  for (const m of json.materials || []) for (const k of ['normalTexture', 'occlusionTexture', 'emissiveTexture']) delete m[k];
  for (const m of json.materials || []) if (m.pbrMetallicRoughness) { delete m.pbrMetallicRoughness.baseColorTexture; delete m.pbrMetallicRoughness.metallicRoughnessTexture; }
  return sealedLoader('').parseAsync(JSON.stringify(json), '');
})();

test('all eighteen people are complete, stand on the floor and share one set of bone directions', async () => {
  let axes = null;
  for (const look of looks) {
    const root = await person(look), { bones, height, hip } = checkPerson(root, look);
    assert.ok(height > 1.45 && height < 2, `${look} ${height}`);
    assert.ok(hip > height * .45 && hip < height * .6, look);
    for (const bone of Object.keys(UAL_TO_CREW)) assert.ok(bones.has(bone), `${look} ${bone}`);
    const own = Object.keys(UAL_TO_CREW).map(name => bones.get(name).getWorldQuaternion(bones.get(name).quaternion.clone()));
    axes ??= own;
    own.forEach((q, i) => assert.ok(q.angleTo(axes[i]) < .02, `${look} ${Object.keys(UAL_TO_CREW)[i]}`));
    const names = []; root.traverse(o => { if (o.isMesh) names.push(o.material.name); });
    assert.ok(names.some(n => n.startsWith('skin')) && names.some(n => n.startsWith('clothes')), look);
  }
});

test('clones move alone but share their meshes, and clips stretch only with leg length', async () => {
  const roots = Object.fromEntries(await Promise.all(['jarvis', 'guard', 'scout'].map(async look => [look, await person(look)])));
  const make = preparePeople(roots, library, clips), a = make('guard'), b = make('guard'), c = make('scout');
  const mesh = m => { let found; m.traverse(o => { if (o.isSkinnedMesh) found ??= o; }); return found; };
  const [first, second] = [mesh(a.model), mesh(b.model)];
  assert.notEqual(first.skeleton, second.skeleton);
  assert.equal(first.geometry, second.geometry);
  assert.equal(first.material, second.material);
  assert.equal(a.clips.size, clips.length);
  const track = (p, clip, name) => p.clips.get(clip).tracks.find(t => t.name === name);
  assert.equal(track(a, 'Walk_Loop', 'Thigh_L.quaternion'), track(c, 'Walk_Loop', 'Thigh_L.quaternion'), 'Rotations are shared');
  assert.ok(track(a, 'Walk_Loop', 'Pelvis.position').values.some((v, i) => Math.abs(v - track(c, 'Walk_Loop', 'Pelvis.position').values[i]) > .01));
  let freed = 0; first.skeleton.dispose = () => freed++;
  first.geometry.addEventListener('dispose', () => assert.fail('shared geometry disposed'));
  disposePerson(a.model); assert.equal(freed, 1);
  assert.throws(() => make('nobody'), /Unknown look/);
});

test('standing people keep their feet under their hips', async () => {
  const make = preparePeople({ jarvis: await person('jarvis') }, library, clips), { model, clips: own } = make('jarvis');
  for (const track of own.get('Idle_Loop').tracks) {
    const [bone, property] = track.name.split('.'), value = track.values.slice(0, track.getValueSize());
    model.getObjectByName(bone)[property].fromArray(value);
  }
  model.updateMatrixWorld(true);
  const at = name => model.getObjectByName(name).getWorldPosition(new Vector3()), l = at('Foot_L'), r = at('Foot_R');
  assert.ok(l.x - r.x > .1 && l.x - r.x < .42, `feet ${l.x - r.x} apart`);
  assert.ok(Math.abs(l.z - r.z) < .25, `feet ${l.z - r.z} staggered`);
  assert.ok(Math.min(at('ball_l').y, at('ball_r').y) > -.02);
  for (const [upper, lower] of CREW_LIMBS.filter(([bone]) => /arm/i.test(bone))) assert.ok(at(lower).y < at(upper).y, `${upper} hangs down`);
});

test('a damaged person is refused before anyone uses it', async () => {
  const root = await person('build');
  root.getObjectByName('head').name = 'other';
  assert.throws(() => checkPerson(root, 'build'), /Missing bone head/);
  root.getObjectByName('other').name = 'head'; root.position.y = .5;
  assert.throws(() => checkPerson(root, 'build'), /height or origin/);
  const jarvis = await person('jarvis');
  assert.throws(() => preparePeople({ jarvis }, { scene: library.scene, animations: [new AnimationClip('Idle_Loop', 0, [])] }, clips), /Invalid crew animation/);
});
