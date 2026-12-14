import { Box3, LoadingManager } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

// Bump once per embedded crew export, independently of the office model.
const url = '/office/assets/crew.glb?v=20261214';

export async function readCrew() {
  const response = await fetch(url, { mode: 'same-origin', redirect: 'error' });
  if (!response.ok) throw new Error(`Crew download failed (${response.status})`);
  return parseCrew(await response.arrayBuffer());
}

export async function parseCrew(data) {
  const header = new DataView(data);
  if (data.byteLength < 12 || header.getUint32(0, true) !== 0x46546c67 ||
      header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== data.byteLength) {
    throw new Error('Expected a complete GLB 2.0 crew file');
  }

  // Only embedded buffers and images. GLTFLoader creates blob URLs for buffer views.
  const manager = new LoadingManager();
  manager.setURLModifier(path => {
    if (/^(blob:|data:)/.test(path)) return path;
    throw new Error('External crew resource');
  });
  const loader = new GLTFLoader(manager);
  loader.register(({ json }) => {
    // A loader can recover from a failed texture request. Reject sidecars
    // before parsing so a partially textured cast cannot become active.
    for (const item of [...(json.buffers || []), ...(json.images || [])]) {
      if (item.uri !== undefined && !/^data:/.test(item.uri)) throw new Error('External crew resource');
    }
    return { name: 'EmbeddedCrew' };
  });
  const { scene } = await loader.parseAsync(data, '');
  return scene;
}

// Keep the common armature and all original parent transforms, even if the
// exporter groups the looks under an armature node instead of the scene.
export function prepareCrew(root, looks, boneNames) {
  const expected = new Set(looks.map(look => 'Crew_' + look));
  const variants = new Map(), bones = new Map();
  root.updateMatrixWorld(true);
  root.traverse(node => {
    if (node.isCamera || node.isLight || node.isSprite || node.isLine || node.isPoints) {
      throw new Error('Unexpected object in crew');
    }
    if (node.isBone) {
      if (bones.has(node.name)) throw new Error('Multiple crew armatures');
      bones.set(node.name, node);
    }
    if (expected.has(node.name)) {
      if (variants.has(node.name) || !node.parent) throw new Error('Duplicate or invalid crew look');
      variants.set(node.name, node);
    }
  });
  for (const name of boneNames) {
    if (!bones.has(name)) throw new Error(`Missing crew bone ${name}`);
  }
  const checkedSkins = new Set();
  for (const name of expected) {
    const variant = variants.get(name);
    if (!variant) throw new Error(`Missing ${name}`);
    let meshes = 0;
    variant.traverse(node => {
      if (node.isBone || (node !== variant && expected.has(node.name))) throw new Error(`Nested rig or look in ${name}`);
      if (!node.isMesh) return;
      const { position, skinIndex, skinWeight } = node.geometry.attributes;
      if (!node.isSkinnedMesh || !node.skeleton || !node.material || !(position?.count >= 3) ||
          skinIndex?.itemSize !== 4 || skinWeight?.itemSize !== 4 ||
          skinIndex.count !== position.count || skinWeight.count !== position.count) {
        throw new Error(`Invalid skin in ${name}`);
      }
      if (!checkedSkins.has(node.skeleton)) {
        const joints = node.skeleton.bones;
        if (joints.some(b => !b || bones.get(b.name) !== b) ||
            boneNames.some(key => !joints.includes(bones.get(key)))) throw new Error(`Detached crew rig in ${name}`);
        checkedSkins.add(node.skeleton);
      }
      meshes++;
    });
    // Measure bound vertices, not the untransformed Blender mesh coordinates.
    const { min, max } = new Box3().setFromObject(variant, true);
    if (!meshes || ![...min, ...max].every(Number.isFinite) || Math.abs(min.y) > .1 ||
        max.y < 1.45 || max.y > 2.25) throw new Error(`Invalid scale or origin for ${name}`);
  }

  const parents = new Map();
  for (const variant of variants.values()) {
    parents.set(variant, variant.parent);
    variant.removeFromParent();
  }
  root.traverse(node => {
    if (node.isMesh) throw new Error('Unassigned crew mesh');
  });
  root.scale.setScalar(.91);
  root.updateMatrixWorld(true);

  // Synchronous, detached template. SkeletonUtils only visits the selected
  // skin and its rig, and never clones the other seventeen looks.
  return function cloneLook(name) {
    const variant = variants.get(name);
    if (!variant) throw new Error(`Unknown look ${name}`);
    const parent = parents.get(variant);
    parent.add(variant);
    try {
      // Keep GLTFLoader's COLOR_0 attributes and shared PBR materials intact
      // for both the office and the inspector. Only the rig needs its own state.
      const model = clone(root);
      // SkeletonUtils creates a skeleton per primitive. A single glTF skin
      // shares its inverse-bind array, so it only needs one GPU bone texture.
      const skins = new Map();
      model.traverse(node => {
        if (!node.isSkinnedMesh) return;
        const key = node.skeleton.boneInverses;
        if (skins.has(key)) node.skeleton = skins.get(key);
        else skins.set(key, node.skeleton);
      });
      return model;
    } finally {
      parent.remove(variant);
    }
  };
}

export function disposeCrew(model) {
  const skins = new Set();
  model.traverse(node => { if (node.isSkinnedMesh) skins.add(node.skeleton); });
  for (const skin of skins) skin.dispose();
}
