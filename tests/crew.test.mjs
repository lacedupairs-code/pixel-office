import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseCrew, prepareCrew, disposeCrew } from '../office3d/crew.mjs';

const looks = ['jarvis', 'build', 'lead', 'part1', 'part2', 'part3', 'guard', 'photo', 'shipper',
  'courier', 'janitor', 'hermes', 'openclaw', 'cortex', 'zero', 'chief', 'scout', 'ollama'];
const joints = ['Pelvis', 'head', 'UpperArm_L', 'UpperArm_R', 'Hand_L', 'Hand_R', 'Foot_L', 'Foot_R', 'ball_l', 'ball_r'];
const file = await readFile(new URL('../office3d/assets/crew.glb', import.meta.url));
const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);

function meshes(root) {
  const result = [];
  root.traverseVisible(node => { if (node.isMesh) result.push(node); });
  return result;
}

test('the real crew export clones one look with independent bones and shared mesh resources', async () => {
  const root = await parseCrew(data);
  const cloneLook = prepareCrew(root, looks, joints);
  assert.equal(meshes(root).length, 0);
  for (const look of looks) {
    const model = cloneLook('Crew_' + look);
    assert.deepEqual(model.scale.toArray(), [.91, .91, .91]);
    const parts = meshes(model);
    assert.ok(parts.length > 0);
    assert.deepEqual(looks.filter(key => model.getObjectByName('Crew_' + key)), [look]);
    assert.ok(parts.every(part => part.isSkinnedMesh && part.skeleton === parts[0].skeleton));
    assert.equal(parts[0].skeleton.getBoneByName('Pelvis'), model.getObjectByName('Pelvis'));
    assert.notEqual(model.getObjectByName('Pelvis'), root.getObjectByName('Pelvis'));
    disposeCrew(model);
  }
  assert.equal(meshes(root).length, 0);
  const a = cloneLook('Crew_hermes'), b = cloneLook('Crew_hermes');
  const [first] = meshes(a), [second] = meshes(b);
  assert.notEqual(first.skeleton, second.skeleton);
  assert.notEqual(a.getObjectByName('head'), b.getObjectByName('head'));
  assert.equal(first.geometry, second.geometry);
  assert.equal(first.material, second.material);
  let disposed = 0;
  first.skeleton.dispose = () => { disposed++; };
  first.geometry.addEventListener('dispose', () => assert.fail('shared geometry disposed'));
  first.material.addEventListener('dispose', () => assert.fail('shared material disposed'));
  disposeCrew(a);
  assert.equal(disposed, 1);
  disposeCrew(b);
});

test('invalid downloads, absent looks, missing bones and detached skins fail before activation', async () => {
  await assert.rejects(parseCrew(data.slice(0, 12)), /complete GLB/);
  const root = await parseCrew(data);
  const build = root.getObjectByName('Crew_build');
  build.name = 'unassigned';
  assert.throws(() => prepareCrew(root, looks, joints), /Missing Crew_build/);
  build.name = 'Crew_build';
  const head = root.getObjectByName('head');
  head.name = 'other';
  assert.throws(() => prepareCrew(root, looks, joints), /Missing crew bone head/);
  head.name = 'head';
  meshes(build)[0].skeleton.bones = [head];
  assert.throws(() => prepareCrew(root, looks, joints), /Detached crew rig/);
});
