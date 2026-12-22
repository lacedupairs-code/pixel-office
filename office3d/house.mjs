// Track House: loads the baked pavilion, lights it, and keeps its screens, water and sky alive.
// The model and its light come from office3d/bake/track/; the walking plan is track-layout.mjs.
import {
  BackSide, Box3, BufferAttribute, CanvasTexture, Color, DoubleSide, Fog, LinearFilter, LoadingManager, LinearMipmapLinearFilter, MathUtils, Matrix4, Mesh,
  MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, PMREMGenerator, RepeatWrapping, ShaderMaterial, SphereGeometry, SRGBColorSpace, TextureLoader, Vector2, Vector3, Vector4, DataTexture, NoColorSpace,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { W, D, ROOMS } from './track-layout.mjs';

const VERSION = '20261221';
const base = '/office/assets/house/';
const { lerp, clamp, smoothstep } = MathUtils;

// Only embedded resources: a model file can never make the page fetch from somewhere else.
export function sealedLoader(url) {
  const manager = new LoadingManager();
  manager.setURLModifier(path => {
    if (path === url || /^(blob:|data:)/.test(path)) return path;
    throw new Error('Expected embedded resources only');
  });
  return new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
}
const url = `${base}house.glb?v=${VERSION}`;
export async function readHouse(small) {
  const images = new TextureLoader(), light = {};
  const [{ scene }, info] = await Promise.all([
    sealedLoader(url).loadAsync(url),
    fetch(`${base}light.json?v=${VERSION}`).then(r => { if (!r.ok) throw new Error('Missing light data'); return r.json(); }),
    ...['floor', 'terrain', 'static', 'probe'].flatMap(layer => ['day', 'night'].map(async time => {
      const t = await images.loadAsync(`${base}${layer}-${time}${small && layer === 'static' ? '-small' : ''}.webp?v=${VERSION}`);
      t.flipY = false; t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
      if (layer === 'probe') { t.generateMipmaps = false; t.minFilter = LinearFilter; }
      light[`${layer}-${time}`] = t;
    })),
  ]);
  return { root: scene, info, light };
}
export async function loadHouse(query, small = false, read = readHouse) {
  if (query.get('campus') === '1' || query.get('bake') === 'export') return null;
  try { const { root, info, light } = await read(small); return prepareHouse(root, info, light); }
  catch (error) { console.warn('Track House unavailable, using the 3D campus.', error); return null; }
}

// ---------------------------------------------------------------- baked light
// Two ways to receive it: `atlas` reads the second texture coordinates, `probe` looks up the light
// arriving from above and below at a point in the room, for people and loose objects.
const LIGHT_CHUNK = `
#if defined( RE_IndirectDiffuse )
  #ifdef HOUSE_ATLAS
    vec3 houseLight = mix( texture2D( houseDay, vHouseUv ).rgb * houseRange.x, texture2D( houseNight, vHouseUv ).rgb * houseRange.y, houseLamp );
  #else
    vec3 houseN = inverseTransformDirection( geometryNormal, viewMatrix );
    vec2 houseP = clamp( ( vHouseWorld.xz - houseArea.xy ) / houseArea.zw, vec2( .004 ), vec2( .996 ) );
    vec2 houseU = vec2( houseP.x * .5, houseP.y ), houseB = vec2( .5 + houseP.x * .5, houseP.y );
    vec3 houseTop = mix( texture2D( houseDay, houseU ).rgb * houseRange.x, texture2D( houseNight, houseU ).rgb * houseRange.y, houseLamp );
    vec3 houseLow = mix( texture2D( houseDay, houseB ).rgb * houseRange.x, texture2D( houseNight, houseB ).rgb * houseRange.y, houseLamp );
    float houseY = houseN.y * .5 + .5;
    vec3 houseLight = mix( houseLow, houseTop, houseY * houseY * ( 3. - 2. * houseY ) ) * mix( .62, 1., smoothstep( 0., .5, vHouseWorld.y ) );
  #endif
  irradiance += PI * houseLight * houseGain;
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
  #if defined( RE_IndirectDiffuse )
    radiance *= mix( .25, 1., clamp( dot( houseLight, vec3( .2126, .7152, .0722 ) ) / houseClear, 0., 1. ) );
  #endif
  #ifdef USE_CLEARCOAT
    clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
  #endif
#endif
`;
function receiver(shared, layer) {
  const atlas = layer !== 'probe';
  return material => {
    if (!material.isMeshStandardMaterial || material.userData.house) return material;
    material.userData.house = layer;
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, shared.common, shared[layer]);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', atlas ? '#include <common>\nattribute vec2 houseUv;\nvarying vec2 vHouseUv;' : '#include <common>\nvarying vec3 vHouseWorld;')
        .replace('#include <project_vertex>', atlas ? '#include <project_vertex>\nvHouseUv = houseUv;' : `#include <project_vertex>
vec4 houseWorld = vec4( transformed, 1. );
#ifdef USE_INSTANCING
houseWorld = instanceMatrix * houseWorld;
#endif
vHouseWorld = ( modelMatrix * houseWorld ).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform sampler2D houseDay, houseNight; uniform vec2 houseRange; uniform float houseLamp, houseGain, houseClear; ${atlas ? 'varying vec2 vHouseUv;' : 'uniform vec4 houseArea; varying vec3 vHouseWorld;'}`)
        .replace('#include <lights_fragment_maps>', LIGHT_CHUNK);
    };
    material.defines = { ...material.defines, ...(atlas ? { HOUSE_ATLAS: '' } : {}) };
    material.customProgramCacheKey = () => `house-${atlas ? 'atlas' : 'probe'}`;
    material.needsUpdate = true;
    return material;
  };
}

// ---------------------------------------------------------------- screens
const INK = '#0d1117';
const ORG_TINT = { HQ: '#ff9c57', Agents: '#a994ff', LacedupBot: '#ff86bd', Jarvis: '#38d3f5' };
function canvas(w, h) { return Object.assign(document.createElement('canvas'), { width: w, height: h }); }
function makeScreen(w, h) {
  const c = canvas(w, h), texture = new CanvasTexture(c);
  texture.flipY = false;  // glTF pictures start at the top left
  texture.colorSpace = SRGBColorSpace; texture.anisotropy = 8;
  const material = new MeshStandardMaterial({ color: '#050608', emissive: '#ffffff', emissiveMap: texture, emissiveIntensity: .7, roughness: .28 });
  return { c, g: c.getContext('2d'), w, h, texture, material, key: '' };
}
const hash = text => { let n = 7; for (const ch of text) n = (n * 31 + ch.charCodeAt(0)) >>> 0; return n; };
const noise = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const FONT = 'Archivo, system-ui, sans-serif';
function fit(g, text, width) {
  if (g.measureText(text).width <= width) return text;
  while (text && g.measureText(`${text}…`).width > width) text = text.slice(0, -1);
  return `${text}…`;
}
function drawWork(s, seat, agent, step) {
  const { g, w, h } = s, seed = hash(seat), busy = agent && ['working', 'thinking'].includes(agent.status), tint = agent ? ORG_TINT[agent.org] || '#ddd' : '#48505c';
  g.fillStyle = agent ? INK : '#07090c'; g.fillRect(0, 0, w, h);
  if (!agent) { g.fillStyle = '#2a313b'; g.font = `600 30px ${FONT}`; g.textAlign = 'center'; g.fillText('TRACK HOUSE', w / 2, h / 2 + 10); g.textAlign = 'left'; return; }
  g.fillStyle = '#161c25'; g.fillRect(0, 0, w, 36); g.fillStyle = tint; g.fillRect(0, 34, w, 2);
  g.font = `600 19px ${FONT}`; g.fillStyle = '#e8ecf2'; g.fillText(fit(g, agent.name, w - 160), 14, 24);
  g.fillStyle = agent.status === 'waiting' ? '#ffc857' : agent.status === 'error' ? '#ff6b5e' : busy ? '#69db8f' : '#76808d'; g.beginPath(); g.arc(w - 20, 18, 7, 0, 7); g.fill();
  if (agent.status === 'waiting') {
    g.fillStyle = '#ffc857'; g.fillRect(28, 84, w - 56, 116); g.fillStyle = '#1b1405'; g.font = `800 34px ${FONT}`; g.fillText('NEEDS YOU', 48, 134); g.font = `500 20px ${FONT}`; g.fillText(fit(g, agent.doing || '', w - 100), 48, 172); return;
  }
  g.fillStyle = '#11161e'; g.fillRect(0, 36, 92, h - 36);
  for (let i = 0; i < 9; i++) { g.fillStyle = i === (seed + step) % 9 ? '#2b3645' : '#1b222c'; g.fillRect(12, 52 + i * 24, 34 + noise(seed + i) * 34, 8); }
  const shift = busy ? step : 0, colors = ['#7f8b9b', tint, '#8fc7a5', '#d6b57c', '#9db4d4'];
  for (let i = 0; i < 10; i++) {
    const n = seed + i + shift, indent = Math.floor(noise(n * 3) * 4) * 18; let x = 108 + indent, y = 54 + i * 21;
    for (let k = 0; k < 4; k++) { const length = 18 + noise(n * 7 + k) * 74; if (x + length > w - 18 || noise(n + k * 9) < .18) break; g.fillStyle = colors[Math.floor(noise(n * 5 + k) * 5)]; g.globalAlpha = busy ? .95 : .5; g.fillRect(x, y, length, 8); x += length + 9; }
  }
  g.globalAlpha = 1;
}
function drawRack(s, i, step, hot) {
  const { g, w, h } = s; g.fillStyle = '#0a0d12'; g.fillRect(0, 0, w, h);
  for (let r = 0; r < 24; r++) {
    const y = 8 + r * (h - 16) / 24, u = (h - 16) / 24 - 5; g.fillStyle = '#151a22'; g.fillRect(8, y, w - 16, u); g.fillStyle = '#1f2631';
    for (let k = 0; k < 9; k++) g.fillRect(16 + k * 12, y + 5, 8, u - 10);
    const vent = (r * 7 + i) % 5 === 0;
    for (let k = 0; k < 5; k++) { const on = noise(i * 91 + r * 13 + k * 7 + (vent ? 0 : step)) > .42; g.fillStyle = !on ? '#26303c' : k === 4 ? (hot ? '#ff9c57' : '#69db8f') : k % 2 ? '#7fc4ff' : '#4aa3ff'; g.fillRect(w - 78 + k * 13, y + u / 2 - 3, 7, 7); }
  }
}
function drawBoard(s, facts, clock) {
  const { g, w, h } = s; g.fillStyle = '#080a0c'; g.fillRect(0, 0, w, h);
  const cells = [['WORKING', facts.working, '#69db8f'], ['NEED YOU', facts.waiting, facts.waiting ? '#ffc857' : '#8a93a0'], ['IN TODAY', facts.total, '#f4efe6'], ['SHIPPED', facts.ships, '#ff8f6b']];
  cells.forEach(([label, value, color], i) => {
    const x = 30 + i * 205; g.fillStyle = '#8a93a0'; g.font = `600 22px ${FONT}`; g.fillText(label, x, 44); g.fillStyle = color; g.font = `800 112px ${FONT}`; g.fillText(String(value), x, 152);
  });
  g.fillStyle = '#1b2027'; g.fillRect(850, 20, 2, h - 40); g.fillStyle = '#f4efe6'; g.font = `800 92px ${FONT}`; g.fillText(clock, 880, 118); g.fillStyle = '#ff8f6b'; g.font = `600 22px ${FONT}`; g.fillText(fit(g, facts.note, 260), 882, 160);
}
function drawBrief(s, facts) {
  const { g, w, h } = s; g.fillStyle = '#10151c'; g.fillRect(0, 0, w, h); g.fillStyle = '#ff8f6b'; g.fillRect(0, 0, 10, h);
  g.fillStyle = '#f4efe6'; g.font = `800 58px ${FONT}`; g.fillText(fit(g, facts.brief, w - 100), 44, 88); g.font = `500 25px ${FONT}`; g.fillStyle = '#9aa5b3'; g.fillText(fit(g, facts.briefNote, w - 100), 46, 132);
  ['Plan', 'Build', 'Review', 'Preview', 'Ship'].forEach((name, i) => { const x = 46 + i * (w - 90) / 5, on = i <= facts.stage; g.fillStyle = on ? '#ff8f6b' : '#2a323d'; g.fillRect(x, 196, (w - 90) / 5 - 14, 12); g.fillStyle = on ? '#f4efe6' : '#6f7a88'; g.font = `600 26px ${FONT}`; g.fillText(name, x, 246); });
  for (let i = 0; i < 26; i++) { const v = 24 + noise(i + 3) * 56; g.fillStyle = i > 20 ? '#ff8f6b' : '#27303b'; g.fillRect(46 + i * (w - 92) / 26, h - 20 - v, (w - 92) / 26 - 7, v); }
}
function drawSign(s) { const { g, w, h } = s; g.fillStyle = '#c9a279'; g.fillRect(0, 0, w, h); g.fillStyle = '#2a211a'; g.font = `800 76px ${FONT}`; g.textAlign = 'center'; g.fillText('TRACK HOUSE', w / 2, h / 2 + 27); g.textAlign = 'left'; }
function drawApps(s, facts, i) {
  const { g, w, h } = s; g.fillStyle = INK; g.fillRect(0, 0, w, h); g.fillStyle = '#8a93a0'; g.font = `600 22px ${FONT}`; g.fillText(['UPTIME', 'APPS', 'TRAFFIC'][i], 18, 36);
  if (i === 1) { g.font = `800 42px ${FONT}`; g.fillStyle = facts.healthy === 'error' ? '#ff6b5e' : facts.healthy === 'waiting' ? '#ffc857' : '#69db8f'; g.fillText(facts.healthy === 'error' ? 'DOWN' : facts.healthy === 'waiting' ? 'CHECK' : 'ALL CLEAR', 18, 110); g.font = `500 22px ${FONT}`; g.fillStyle = '#c4ccd6'; g.fillText(fit(g, facts.health, w - 36), 18, 150); return; }
  g.strokeStyle = i ? '#7fc4ff' : '#69db8f'; g.lineWidth = 4; g.beginPath(); for (let x = 0; x <= 40; x++) g[x ? 'lineTo' : 'moveTo'](18 + x * (w - 36) / 40, h * .66 - noise(x + i * 50) * h * .28 - Math.sin(x * .3) * 14); g.stroke();
}

// ---------------------------------------------------------------- scene
export function prepareHouse(root, info, light) {
  const areas = info?.areas, screens = new Map(), glows = [], materials = new Set(), floor = new Box3(), bounds = new Box3();
  if (!areas || !['floor', 'static', 'terrain', 'probe'].every(k => light[`${k}-day`] && light[`${k}-night`] && info.range?.[`${k}-day`] > 0 && info.range?.[`${k}-night`] > 0)) throw new Error('Incomplete light data');
  const lamp = { value: 0 }, gain = { value: 1 }, shared = { common: { houseLamp: lamp, houseGain: gain, houseClear: { value: .35 } } };
  for (const k of ['floor', 'static', 'terrain', 'probe']) shared[k] = { houseDay: { value: light[`${k}-day`] }, houseNight: { value: light[`${k}-night`] }, houseRange: { value: new Vector2(info.range[`${k}-day`], info.range[`${k}-night`]) } };
  shared.probe.houseArea = { value: new Vector4(...areas.probe) };
  const receive = { floor: receiver(shared, 'floor'), static: receiver(shared, 'static'), terrain: receiver(shared, 'terrain'), probe: receiver(shared, 'probe') };
  root.updateMatrixWorld(true);
  let turntable = null, water = null; const crowd = [];
  const named = (node, test) => { for (let n = node; n && n !== root; n = n.parent) if (test.test(n.name)) return n.name; return ''; };
  const all = []; root.traverse(node => all.push(node));
  const clones = new Map();  // one material can appear in several light layers
  for (const node of all) {
    if (node.isLight || node.isCamera || node.isSkinnedMesh || node.isSprite || node.isPoints || node.isLine) throw new Error('Expected static meshes');
    if (node.name === 'Turntable') turntable = node;
    if (!node.isMesh) continue;
    const g = node.geometry, m = node.material;
    if (Array.isArray(m) || !(g.attributes.position?.count >= 3)) throw new Error('Unexpected mesh');
    g.computeBoundingBox(); bounds.copy(g.boundingBox).applyMatrix4(node.matrixWorld);
    if (![...bounds.min, ...bounds.max].every(Number.isFinite)) throw new Error('Invalid mesh bounds');
    const screen = named(node, /^Screen_/), layer = named(node, /^House_floor/) ? 'floor' : named(node, /^House_static/) ? 'static' : named(node, /^terrain/) ? 'terrain' : 'probe';
    if (layer === 'floor') floor.union(bounds);
    node.castShadow = node.receiveShadow = true;
    if (screen) {
      const id = screen.slice(7), wide = id === 'board' ? [1180, 184] : id === 'briefing' ? [1024, 440] : id === 'sign' ? [1024, 112] : id.startsWith('rack') ? [192, 512] : [512, 288];
      const s = makeScreen(...wide); node.material = s.material; node.castShadow = false; s.mesh = node; screens.set(id, s); node.layers.enable(0); continue;
    }
    if (m.name === 'Water') { water = node; node.receiveShadow = true; node.castShadow = false; continue; }
    if (m.name === 'Glass') { node.castShadow = node.receiveShadow = false; node.layers.set(1); glows.glass = m; m.transparent = true; m.opacity = .1; m.depthWrite = false; m.roughness = .04; m.metalness = 0; m.side = DoubleSide; m.envMapIntensity = 1.6; continue; }
    const glow = /^(Light|Ring) /.test(m.name);
    if (glow) { node.castShadow = false; if (!glows.includes(m)) glows.push(m); m.color.set('#111'); continue; }
    if (layer !== 'probe') {
      const uv = g.attributes.uv1; if (!uv) throw new Error(`Missing light coordinates on ${m.name}`);
      g.setAttribute('houseUv', uv);
    }
    const key = `${m.uuid}:${layer}`; if (!clones.has(key)) clones.set(key, m.userData.house && m.userData.house !== layer ? m.clone() : m);
    const own = clones.get(key); node.material = receive[layer](own); materials.add(own);
    for (const map of [own.map, own.normalMap]) if (map) map.anisotropy = layer === 'floor' || layer === 'static' ? 8 : 2;
    if (own.metalness > .5) { own.envMapIntensity = 1.3; own.roughness = Math.max(own.roughness, .34); }  // polished chair legs would flare in the sun
    // Scattered planting is far away: it never needs contact shading, and thins out on small devices.
    const outdoors = /pine|fern|shrub|boulder|rock/.test(named(node, /^i_|^i /) + g.name + node.name) || layer === 'terrain' || own.name === 'Reeds';
    if (outdoors) { node.layers.set(1); if (node.isInstancedMesh) { node.userData.full = node.count; crowd.push(node); } if (own.name === 'Reeds' || own.name === 'Ground') node.castShadow = false; }
    if (node.isInstancedMesh) node.computeBoundingSphere();
  }
  if (!turntable || !water || screens.size < 25 || floor.min.x > 1 || floor.min.z > 1 || floor.max.x < W - 1 || floor.max.z < D - 1 || floor.max.x > W * 2) throw new Error('The model does not cover the Track House plan');
  return { root, lamp, gain, receive: receive.probe, screens, glows, turntable, water, crowd, range: info.range, sun: info.sun, environments: null, facts: null };
}

// Distant light: a soft vertical gradient the fog dissolves into.
function skyDome() {
  const material = new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false, uniforms: { low: { value: new Color() }, high: { value: new Color() }, sunward: { value: new Color() }, sunAt: { value: new Vector3() } },
    vertexShader: 'varying vec3 v; void main(){ v = normalize( position ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }',
    fragmentShader: `uniform vec3 low, high, sunward, sunAt; varying vec3 v;
      void main(){ vec3 d = normalize( v ); float h = clamp( d.y, 0., 1. ), s = max( dot( d, sunAt ), 0. );
        gl_FragColor = vec4( mix( low, high, pow( h, .55 ) ) + sunward * ( pow( s, 6. ) * .35 + pow( s, 90. ) * 1.4 ), 1. ); }`,
  });
  const mesh = new Mesh(new SphereGeometry(180, 32, 20), material); mesh.layers.set(1); mesh.frustumCulled = false; mesh.renderOrder = -10; return mesh;
}
function ripples() {
  const n = 256, h = new Float32Array(n * n), data = new Uint8Array(n * n * 4), waves = [];
  for (let i = 0; i < 26; i++) waves.push([Math.round((noise(i) - .5) * 22), Math.round((noise(i + 40) - .5) * 22), noise(i + 80) * 6.28, .5 + noise(i + 7)]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (const [a, b, p, k] of waves) h[y * n + x] += Math.sin((a * x + b * y) / n * 2 * Math.PI + p) * k / (1 + Math.hypot(a, b) * .3);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (y * n + x) * 4, dx = h[y * n + (x + 1) % n] - h[y * n + x], dy = h[((y + 1) % n) * n + x] - h[y * n + x]; data[i] = clamp(128 + dx * 150, 0, 255); data[i + 1] = clamp(128 + dy * 150, 0, 255); data[i + 2] = 255; data[i + 3] = 255; }
  const t = new DataTexture(data, n, n); t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = NoColorSpace; t.magFilter = LinearFilter; t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; t.needsUpdate = true; return t;
}
// The pool mirrors the building on High; a plain dark surface with sky highlights stands in on Low.
function makePool(house, scene) {
  const source = house.water, map = ripples(), y = source.getWorldPosition(new Vector3()).y || 0, box = new Box3().setFromObject(source);
  const plain = new MeshPhysicalMaterial({ color: '#223a3d', roughness: .12, metalness: 0, normalMap: map, envMapIntensity: 1.1, specularIntensity: .22 });
  map.repeat.set(.16, .16); plain.normalScale.set(.07, .07); house.receive(plain); source.material = plain; source.layers.set(1);
  const plane = new PlaneGeometry(box.max.x - box.min.x, box.max.z - box.min.z);
  const mirror = new Reflector(plane, {
    textureWidth: 1024, textureHeight: 640, clipBias: .02, multisample: 0,
    shader: {
      name: 'Pool', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 vP; varying vec3 vW; void main(){ vP = textureMatrix * vec4( position, 1. ); vW = ( modelMatrix * vec4( position, 1. ) ).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }',
      fragmentShader: `uniform sampler2D tDiffuse, bumps; uniform vec3 deep, haze, sunAt, sunColor; uniform float time, fogNear, fogFar; varying vec4 vP; varying vec3 vW;
        void main(){
          vec2 a = texture2D( bumps, vW.xz * .16 + time * vec2( .006, .009 ) ).xy - .5, b = texture2D( bumps, vW.zx * .37 - time * vec2( .011, .005 ) ).xy - .5; vec2 r = a + b * .6;
          vec4 p = vP; p.xy += r * vec2( .05, .16 ) * p.w; vec3 view = normalize( cameraPosition - vW );
          vec3 n = normalize( vec3( r.x * .14, 1., r.y * .14 ) ); float f = .06 + .94 * pow( 1. - max( dot( view, n ), 0. ), 4. );
          vec3 seen = texture2DProj( tDiffuse, p ).rgb; seen /= 1. + 1.4 * max( seen.r, max( seen.g, seen.b ) ); vec3 c = deep + seen * clamp( f * 1.5 + .2, 0., .9 );
          c += sunColor * pow( max( dot( reflect( -view, n ), sunAt ), 0. ), 700. ) * .8;
          float d = distance( cameraPosition, vW ); gl_FragColor = vec4( mix( c, haze, smoothstep( fogNear, fogFar, d ) ), 1. ); }`,
    },
  });
  Object.assign(mirror.material.uniforms, { bumps: { value: map }, deep: { value: new Color() }, haze: { value: new Color() }, sunAt: { value: new Vector3() }, sunColor: { value: new Color() }, time: { value: 0 }, fogNear: { value: 1 }, fogFar: { value: 2 } });
  mirror.geometry.dispose(); mirror.geometry = source.geometry.clone();
  const packed = source.geometry.attributes.position, open = new Float32Array(packed.count * 3), point = new Vector3();
  for (let i = 0; i < packed.count; i++) point.fromBufferAttribute(packed, i).applyMatrix4(source.matrixWorld).toArray(open, i * 3);
  mirror.geometry.setAttribute('position', new BufferAttribute(open, 3)); mirror.geometry.boundingBox = mirror.geometry.boundingSphere = null;
  // Reflector mirrors about the mesh's own +z axis, so stand the pool geometry up and lay the mesh down.
  const lay = new Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, box.max.y, 0); mirror.geometry.applyMatrix4(lay.clone().invert()); mirror.applyMatrix4(lay);
  mirror.layers.set(1); scene.add(mirror);
  const reflect = mirror.onBeforeRender; let stale = true;
  mirror.onBeforeRender = (...args) => { if (!stale) return; stale = false; mirror.getReflectionCamera(args[2]).layers.mask = args[2].layers.mask; house.root.traverse(o => { if (o.userData.noMirror) o.visible = false; }); reflect.apply(mirror, args); house.root.traverse(o => { if (o.userData.noMirror) o.visible = true; }); };
  return { plain: source, mirror, map, next() { stale = true; }, level: y };
}

export function installHouse(house, { scene, renderer, camera, gtao, sun, hemi }) {
  scene.add(house.root); camera.layers.enable(1);
  house.sky = skyDome(); scene.add(house.sky); scene.fog = new Fog(0, 20, 120); scene.background = null;
  house.pool = makePool(house, scene);
  gtao.camera = camera.clone(); gtao.updateGtaoMaterial({ radius: .32, thickness: .5, distanceExponent: 1.5, scale: 1.1 }); gtao.updatePdMaterial({ radius: 5 }); gtao.blendIntensity = .7;
  hemi.intensity = 0;
  // Fit the sun's shadow map to the pavilion and the first row of trees.
  sun.target.position.set(18, 0, 12); Object.assign(sun.shadow.camera, { left: -25, right: 25, bottom: -22, top: 22, near: 1, far: 110 }); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.autoUpdate = false;
}
export function houseQuality(house, high) {
  house.high = high; house.pool.mirror.visible = high; house.pool.plain.visible = !high;
  for (const mesh of house.crowd) mesh.count = high ? mesh.userData.full : Math.ceil(mesh.userData.full * .45);
}
// lamp runs from 0 (day) to 1 (night). Every value is absolute, so repeated clock updates never drift.
export function lightHouse(house, { scene, renderer, sun, bloom }, night, sky) {
  const lamp = clamp(sky?.lampIntensity ?? Number(night), 0, 1), dusk = 1 - Math.abs(2 * lamp - 1); house.lamp.value = lamp; house.gain.value = lerp(1, 1.15, lamp);
  const [x, y, z] = house.sun, at = new Vector3(x, y, z);
  if (sky && lamp < .5) at.fromArray(sky.sunPos).sub(new Vector3(W / 2, 0, D / 2)).normalize().lerp(new Vector3(x, y, z), .45).setY(Math.max(.3, at.y)).normalize();
  sun.position.set(18, 0, 12).addScaledVector(at, 60);
  sun.color.set('#ffe0b8').lerp(new Color('#9db9ff'), lamp); if (sky) sun.color.lerp(new Color(sky.sunColor), .5 * dusk);
  sun.intensity = lerp(4.1, .34, smoothstep(lamp, 0, 1));
  const u = house.sky.material.uniforms, pool = house.pool.mirror.material.uniforms;
  u.low.value.set('#dfe3da').lerp(new Color('#1a2740'), lamp); u.high.value.set('#86a9c4').lerp(new Color('#070d1c'), lamp); u.sunward.value.set('#ffd9a0').lerp(new Color('#3a4f86'), lamp);
  if (sky) { u.low.value.lerp(new Color('#f0b48c'), .7 * dusk); u.high.value.lerp(new Color('#5d6fa0'), .5 * dusk); }
  u.sunAt.value.copy(at); pool.sunAt.value.copy(at); pool.sunColor.value.copy(sun.color).multiplyScalar(sun.intensity / 4);
  scene.fog.color.copy(u.low.value).multiplyScalar(lerp(.86, .55, lamp)); pool.haze.value.copy(scene.fog.color); pool.deep.value.set('#15282a').lerp(new Color('#040a12'), lamp);
  house.hazeDepth = lerp(74, 58, lamp);
  if (house.environments) scene.environment = lamp > .5 ? house.environments.night : house.environments.day;
  scene.environmentIntensity = lerp(.75, .9, lamp);
  renderer.toneMappingExposure = lerp(.98, 1.22, lamp);
  bloom.strength = lerp(.09, .26, lamp); bloom.threshold = lerp(1.5, 1.0, lamp); bloom.radius = .5;
  for (const m of house.glows) m.emissiveIntensity = m.name.startsWith('Ring') ? lerp(1.5, 3.2, lamp) : lerp(1.15, 3., lamp);
  for (const [id, s] of house.screens) s.material.emissiveIntensity = id === 'sign' ? lerp(.55, .8, lamp) : lerp(1.0, .92, lamp);
}
// Reflections come from the finished room itself, once for day and once for night.
export function captureHouse(house, tools, night, sky) {
  const { scene, renderer, sun } = tools, pmrem = new PMREMGenerator(renderer), at = new Vector3(18.4, 2.6, 13.6), out = {};
  const { near, far } = scene.fog, mirror = house.pool.mirror.visible; house.pool.mirror.visible = false; house.pool.plain.visible = true; scene.fog.near = 60; scene.fog.far = 160;
  scene.traverse(o => { if (o.isMesh) { o.userData.mask = o.layers.mask; o.layers.enable(0); } });
  for (const time of ['day', 'night']) { house.environments = null; lightHouse(house, tools, time === 'night'); scene.environment = null; sun.shadow.needsUpdate = true; out[time] = pmrem.fromScene(scene, 0, .1, 250, { size: 256, position: at }).texture; }
  scene.traverse(o => { if (o.isMesh && o.userData.mask !== undefined) { o.layers.mask = o.userData.mask; delete o.userData.mask; } });
  scene.fog.near = near; scene.fog.far = far; house.pool.mirror.visible = mirror; house.pool.plain.visible = !mirror; pmrem.dispose();
  house.environments = out; lightHouse(house, tools, night, sky);
}
// Screens repaint only when what they show has changed.
export function paintScreens(house, { agents, seatOf, facts, now, still }) {
  const step = still ? 0 : Math.floor(now * 1.6), bySeat = new Map(); for (const a of agents) { const id = seatOf(a); if (id && !bySeat.has(id)) bySeat.set(id, a); }
  const clock = new Date().toTimeString().slice(0, 5), hot = agents.some(a => a.id === 'ollama' && a.status === 'thinking');
  for (const [id, s] of house.screens) {
    let key, draw;
    if (id === 'board') { key = JSON.stringify([facts.working, facts.waiting, facts.total, facts.ships, facts.note, clock]); draw = () => drawBoard(s, facts, clock); }
    else if (id === 'briefing') { key = `${facts.brief}|${facts.briefNote}|${facts.stage}`; draw = () => drawBrief(s, facts); }
    else if (id === 'sign') { key = 'sign'; draw = () => drawSign(s); }
    else if (id.startsWith('rack')) { const i = Number(id.slice(4)), t = Math.floor((step + i) / 2); key = `${t}|${hot}`; draw = () => drawRack(s, i, t, hot); }
    else if (/^guard/.test(id)) { const i = id === 'guard' ? 1 : id === 'guard0' ? 0 : 2; key = `${facts.healthy}|${facts.health}`; draw = () => drawApps(s, facts, i); }
    else { const a = bySeat.get(id === 'ship' ? 'ship' : id), busy = a && ['working', 'thinking'].includes(a.status); key = a ? `${a.name}|${a.status}|${a.doing}|${busy ? step : 0}` : ''; draw = () => drawWork(s, id, a, step); }
    if (s.key === key && s.drawn) continue;
    s.key = key; s.drawn = true; draw(); s.texture.needsUpdate = true;
  }
}
export function animateHouse(house, dt, now, still) {
  const u = house.pool.mirror.material.uniforms; if (!still) { u.time.value = now; house.pool.map.offset.set(now * .004, now * .006); house.turntable.rotateY(dt * .35); }
}
export function hazeHouse(house, scene, camera, target) {
  scene.fog.near = camera.position.distanceTo(target) + 16; scene.fog.far = scene.fog.near + house.hazeDepth; house.sky.position.copy(camera.position);
  const u = house.pool.mirror.material.uniforms; u.fogNear.value = scene.fog.near; u.fogFar.value = scene.fog.far;
}

// Frame the pavilion from the front right, whatever the window's shape.
export function houseOverview(aspect, fov) {
  const target = new Vector3(18.4, 0, 13.2), eye = new Vector3(.6, .82, .8).normalize(), right = new Vector3(eye.z, 0, -eye.x).normalize(), up = new Vector3().crossVectors(eye, right), half = Math.tan(fov * Math.PI / 360) * .9; let distance = 0;
  const corners = []; for (let a = 0; a < 360; a += 15) corners.push([(Math.cos(a * Math.PI / 180) > 0 ? 24 : 12) + 11.9 * Math.cos(a * Math.PI / 180), 12 + 11.9 * Math.sin(a * Math.PI / 180)]);
  for (const [x, z] of corners) for (const y of [0, (18 - x) * .6 + (12 - z) * .8 > 2 ? 3.3 : .5]) { const p = new Vector3(x, y, z).sub(target); distance = Math.max(distance, p.dot(eye) + Math.max(Math.abs(p.dot(right)) / aspect, Math.abs(p.dot(up))) / half); }
  return { target, pos: target.clone().addScaledVector(eye, distance) };
}
export const VIEWS = {
  desks: { target: new Vector3(10.4, .6, 8), pos: new Vector3(18.2, 8.6, 17.6) },
  lounge: { target: new Vector3(20.5, .7, 13), pos: new Vector3(28.6, 7.6, 24.2) },
};
export { ROOMS as HOUSE_ROOMS };
