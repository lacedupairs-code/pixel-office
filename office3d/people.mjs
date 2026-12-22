// The crew: one embedded GLB per person (made by office3d/bake/track/people.py). Everyone's bones share
// the same world axes, so animations are converted once and only the hip height is scaled per person.
import { Box3, DoubleSide, AnimationClip, VectorKeyframeTrack, Vector3 } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { sealedLoader } from './house.mjs';
import { retargetClips, UAL_BODY, UAL_TO_CREW, CREW_LIMBS } from './retarget.js';

const VERSION = '20261221';
const REFERENCE = 'jarvis';

export async function readPeople(looks, onOne = () => {}) {
  const entries = await Promise.all(looks.map(async look => {
    const url = `/office/assets/people/${look}.glb?v=${VERSION}`;
    const { scene } = await sealedLoader(url).loadAsync(url);
    onOne(); return [look, scene];
  }));
  return Object.fromEntries(entries);
}

// Check one person before anybody uses them: a single rig, clean weights, standing on the floor.
export function checkPerson(root, look) {
  const bones = new Map(), skins = new Set(); let meshes = 0;
  root.updateMatrixWorld(true);
  root.traverse(node => {
    if (node.isCamera || node.isLight || node.isSprite || node.isLine || node.isPoints) throw new Error(`Unexpected object in ${look}`);
    if (node.isBone) { if (bones.has(node.name)) throw new Error(`Two rigs in ${look}`); bones.set(node.name, node); }
    if (!node.isMesh) return;
    const { position, skinIndex, skinWeight } = node.geometry.attributes;
    if (!node.isSkinnedMesh || !node.skeleton || !(position?.count >= 3) || skinIndex?.count !== position.count || skinWeight?.count !== position.count) throw new Error(`Invalid skin in ${look}`);
    skins.add(node.skeleton); meshes++;
  });
  for (const name of Object.keys(UAL_BODY)) if (!bones.has(name)) throw new Error(`Missing bone ${name} in ${look}`);
  for (const skin of skins) if (skin.bones.some(b => !b || bones.get(b.name) !== b)) throw new Error(`Detached rig in ${look}`);
  const { min, max } = new Box3().setFromObject(root, true);
  if (!meshes || ![...min, ...max].every(Number.isFinite) || Math.abs(min.y) > .1 || max.y < 1.4 || max.y > 2.1) throw new Error(`Invalid height or origin for ${look}`);
  return { bones, height: max.y, hip: bones.get('Pelvis').getWorldPosition(new Vector3()).y };
}

// The library's standing clips use an action hero's wide, staggered stance: bring the feet back under the hips.
const standEasy = (clip, bone) => /^(Idle|Interact|PickUp)/.test(clip) && /^(Thigh|calf|Foot|ball)_/.test(bone) ? .72 : 0;

export function preparePeople(roots, library, clipNames, dress = m => m) {
  const people = new Map(), done = new Set();
  for (const [look, root] of Object.entries(roots)) {
    const facts = checkPerson(root, look);
    root.traverse(o => {
      if (!o.isMesh || done.has(o.material)) return;
      const m = o.material; done.add(m);
      if (/^(hair|clothes)/.test(m.name)) m.side = DoubleSide;
      if (/^hair/.test(m.name)) { m.transparent = false; m.alphaTest = .42; m.depthWrite = true; m.roughness = .5; }
      if (/^eye(brows|lashes)/.test(m.name)) { m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -1; }
      m.envMapIntensity = /^skin/.test(m.name) ? .55 : /^eyes/.test(m.name) ? 1.4 : .5;
      if (m.map) m.map.anisotropy = 4;
      dress(m);
    });
    people.set(look, { root, ...facts });
  }
  const reference = people.get(REFERENCE);
  const shared = retargetClips(reference.root, library.scene, library.animations, { names: UAL_TO_CREW, restClip: 'A_TPose', hip: 'Pelvis', clips: clipNames, limbs: CREW_LIMBS, ease: standEasy, groundFeet: ['Foot_L', 'Foot_R', 'ball_l', 'ball_r'] });
  for (const name of clipNames) {
    const clip = shared.get(name);
    if (!clip || !(clip.duration > 0) || !clip.validate() || clip.tracks.length < Object.keys(UAL_BODY).length + 1) throw new Error(`Invalid crew animation ${name}`);
  }
  for (const person of people.values()) {
    const scale = person.hip / reference.hip;
    person.clips = new Map([...shared].map(([name, clip]) => [name, new AnimationClip(name, clip.duration, clip.tracks.map(track =>
      track.name === 'Pelvis.position' ? new VectorKeyframeTrack(track.name, track.times, track.values.map(v => v * scale)) : track))]));
  }
  return look => {
    const person = people.get(look); if (!person) throw new Error(`Unknown look ${look}`);
    const model = clone(person.root), skins = new Map();
    // One glTF skin becomes a skeleton per mesh; sharing it again keeps one bone texture per person.
    model.traverse(node => { if (!node.isSkinnedMesh) return; const key = node.skeleton.boneInverses; if (skins.has(key)) node.skeleton = skins.get(key); else skins.set(key, node.skeleton); });
    return { model, clips: person.clips, height: person.height };
  };
}
export function disposePerson(model) {
  const skins = new Set(); model.traverse(node => { if (node.isSkinnedMesh) skins.add(node.skeleton); });
  for (const skin of skins) skin.dispose();
}
