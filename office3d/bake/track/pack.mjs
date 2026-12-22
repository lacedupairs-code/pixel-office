// Shrinks an exported model for the web: WebP textures, meshopt geometry, repeated objects instanced.
//   node pack.mjs <node_modules folder> <in.glb> <out.glb> <house|person>
// @gltf-transform/{core,functions,extensions}, meshoptimizer and sharp are build tools, so they are
// installed beside the bake rather than added to the app.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const [modules, input, output, kind] = process.argv.slice(2);
const from = createRequire(path.resolve(modules, 'x.js'));
const load = name => import(pathToFileURL(from.resolve(name)));
const { NodeIO } = await load('@gltf-transform/core'), { ALL_EXTENSIONS } = await load('@gltf-transform/extensions');
const { dedup, instance, prune, textureCompress, meshopt, weld, simplify, unweld, listTextureSlots } = await load('@gltf-transform/functions');
const { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } = await load('meshoptimizer'), sharp = (await load('sharp')).default;
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const { Logger } = await load('@gltf-transform/core');
const doc = (await io.read(input)).setLogger(new Logger(Logger.Verbosity.ERROR));
const count = () => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() || 0) / 3, 0), 0);
const before = count();
await doc.transform(dedup({ propertyTypes: ['Accessor', 'Texture', 'Material'] }));
if (kind === 'house') {
  // the turning display shoe moves on its own, so it cannot share the shelf's instances
  for (const node of doc.getRoot().listNodes()) if (node.getName() === 'Turntable') {
    const mesh = node.getMesh().clone(); node.setMesh(mesh);
    for (const old of mesh.listPrimitives()) {  // its own data too, or packing would shrink it twice
      const prim = old.clone(); mesh.removePrimitive(old).addPrimitive(prim); prim.setIndices(old.getIndices().clone());
      for (const key of prim.listSemantics()) prim.setAttribute(key, old.getAttribute(key).clone());
    }
  }
  await doc.transform(instance({ min: 3 }));
}
else {
  // hair, eyes and faces keep their detail; clothes and bodies are seen from a few metres away
  await doc.transform(weld());
  await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: .55, error: .0012, lockBorder: true }));
}
const size = kind === 'house' ? [1024, 1024] : [1024, 1024];
await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: size, quality: 82, slots: /^(?!normalTexture).*$/ }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: kind === 'house' ? [1024, 1024] : [512, 512], quality: 86, slots: /^normalTexture$/ }),
  prune({ keepAttributes: true, keepLeaves: true }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizeTexcoord: 14, quantizePosition: kind === 'house' ? 16 : 14 }),
);
fs.mkdirSync(path.dirname(output), { recursive: true });
await io.write(output, doc);
console.log(path.basename(output), `${Math.round(before)} -> ${Math.round(count())} triangles`, `${(fs.statSync(output).size / 1e6).toFixed(2)} MB`, `${doc.getRoot().listTextures().length} textures`);
