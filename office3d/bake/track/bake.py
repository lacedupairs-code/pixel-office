"""Lights Track House with Cycles and writes what the page loads.

  blender -b <house.blend> --python bake.py -- <output folder> [quick] [layer ...]

Writes house-raw.glb plus day/night light as float arrays: `floor` and `terrain` are seen from above,
`static` is an atlas on the second texture coordinates, and `probe` holds the light arriving from
above and below at hip height, for people and loose objects. pack.py turns those into small files.
The sun's direct light and its shadows stay live in the page, so only its bounce is baked.
"""
import bpy, sys, os, json, math, time
import numpy as np
from mathutils import Vector
args = sys.argv[sys.argv.index('--') + 1:]; OUT = os.path.abspath(args[0]); QUICK = 'quick' in args; os.makedirs(OUT, exist_ok=True)
S, C = bpy.context.scene, bpy.context; D = bpy.data
FLOOR, TERRAIN, PROBE = (-1, -1, 38, 26), (-107, -113, 250, 250), (-1, -2, 45, 28)  # x, z, width, depth
SUN = Vector((-.62, .38, .66)).normalized()  # Blender axes: from the back left, low and warm
layers = {}
for o in D.objects: layers.setdefault(o.get('layer'), []).append(o)
flat = lambda co, r: ((co.x - r[0]) / r[2], 1 - (-co.y - r[1]) / r[3])
def planar(o, r):
    u = o.data.uv_layers.new(name='Light')
    for l in o.data.loops: u.data[l.index].uv = flat(o.data.vertices[l.vertex_index].co, r)
def only(obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    C.view_layer.objects.active = obs[0]
for o in layers['floor']: planar(o, FLOOR)
for o in layers['terrain']: planar(o, TERRAIN)
t0 = time.time()
for k in ('floor', 'static'):  # one object each: baking has a fixed cost per object
    for o in layers[k]: o.data.uv_layers.active_index = 0
    only(layers[k]); bpy.ops.object.join(); layers[k] = [C.view_layer.objects.active]; layers[k][0].name = 'House ' + k
obs = layers['static']
for o in obs: o.data.uv_layers.new(name='Light'); o.data.uv_layers.active = o.data.uv_layers['Light']
only(obs); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0, area_weight=0, correct_aspect=False, scale_to_bounds=False)
bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(rotate=True, rotate_method='AXIS_ALIGNED', margin_method='FRACTION', margin=.0007, shape_method='AABB'); bpy.ops.object.mode_set(mode='OBJECT'); print('UNWRAP', round(time.time() - t0, 1))

# probe planes: they read the light but nothing else sees them
def plane(name, up, area=PROBE, y=1.):
    x, z, w, d = area; me = D.meshes.new(name); v = [(x, -z, y), (x + w, -z, y), (x + w, -z - d, y), (x, -z - d, y)]; me.from_pydata(v, [], [(3, 2, 1, 0) if up else (0, 1, 2, 3)]); o = D.objects.new(name, me); S.collection.objects.link(o); planar(o, area)
    m = D.materials.new(name); m.use_nodes = True; me.materials.append(m); assert (me.polygons[0].normal.z > 0) == up
    for k in ('visible_diffuse', 'visible_glossy', 'visible_shadow', 'visible_transmission', 'visible_volume_scatter'): setattr(o, k, False)
    return o
# the floor is read just above its tiles, rugs' edges and inlays, which overlap when seen from above
probes = {'floor': plane('floor_light', True, FLOOR, .0065), 'probe_up': plane('probe_up', True), 'probe_down': plane('probe_down', False)}

p = C.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
for d in p.devices: d.use = d.type == 'OPTIX'
S.render.engine = 'CYCLES'; S.cycles.device = 'GPU'; S.cycles.sample_clamp_indirect = 6; S.cycles.max_bounces = 6; S.cycles.diffuse_bounces = 5; S.cycles.caustics_reflective = S.cycles.caustics_refractive = False; S.render.use_persistent_data = True
for o in layers['glass']: o.hide_render = True
S.world = D.worlds.new('w'); S.world.use_nodes = True; bg = S.world.node_tree.nodes['Background']
sun = D.objects.new('sun', D.lights.new('sun', 'SUN')); S.collection.objects.link(sun); sun.rotation_euler = SUN.to_track_quat('Z', 'Y').to_euler(); sun.data.angle = .02
glow = {m.name: m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'] for m in D.materials if m.name.startswith(('Light', 'Ring'))}
lamps = []
def lamp(x, z, y, size, power, color):
    l = D.lights.new('lamp', 'AREA'); l.shape = 'DISK'; l.size = size; l.energy = power; l.color = color; l.spread = math.radians(130); o = D.objects.new('lamp', l); S.collection.objects.link(o); o.location = (x, -z, y); lamps.append(o)
warm, soft, cool, coral = (1, .68, .38), (1, .8, .58), (.45, .72, 1), (1, .55, .38)
for x, z, y, s, w, c in ((9.2, 5.6, 2.9, 1.6, 46, warm), (14.2, 5.3, 2.9, 1.6, 46, warm), (11.2, 10.4, 2.9, 1.6, 44, (.78, .7, 1)), (6, 10.2, 2.9, 1.6, 44, (1, .62, .66)), (9.3, 16.9, 2.4, 1.9, 60, warm), (26.4, 6.6, 3, 1.4, 52, (1, .6, .3)), (16.2, 17.9, 3.4, 1.6, 60, (1, .9, .8)), (20, 5.6, 2.6, 1.8, 40, cool),
                         (22.9, 17.6, 2.9, 1.8, 54, warm), (29.6, 12.2, 3, 1.8, 58, soft), (28.2, 17.3, 2.7, 1.5, 38, cool), (18.6, 11.6, 5.4, 1., 60, soft), (18.6, 11.6, 1.1, .8, 12, warm)): lamp(x, z, y, s, w, c)
for i in range(22):  # the light ribbon washes the back straight
    a = i / 21; q = (24 + 9.35 * math.cos(math.radians(-10 - 80 * min(1, a * 3))), 12 + 9.35 * math.sin(math.radians(-10 - 80 * min(1, a * 3)))) if a < 1 / 3 else (24 - 12 * (a * 3 - 1), 2.65) if a < 2 / 3 else (12 + 9.35 * math.cos(math.radians(-90 - 95 * (a * 3 - 2))), 12 + 9.35 * math.sin(math.radians(-90 - 95 * (a * 3 - 2))))
    lamp(*q, 3.08, .5, 14, soft)

def setup(which):
    day, night, sunny = which == 'day', which == 'night', which == 'sun'
    bg.inputs[0].default_value = (.6, .76, 1, 1) if day else (.16, .26, .55, 1); bg.inputs[1].default_value = .62 if day else .1 if night else 0
    sun.hide_render = not sunny; sun.data.energy = 4.2; sun.data.color = (1, .88, .72)
    for o in lamps: o.hide_render = not night
    for s in glow.values(): s.default_value = 0 if sunny else 3. if day else 9.
ONLY = [a for a in args[1:] if a != 'quick']
SIZE = {'floor': (2048, 1402), 'terrain': (1024, 1024), 'static': (4096, 4096), 'probe_up': (180, 112), 'probe_down': (180, 112)}
SAMPLES = {'floor': 400, 'terrain': 256, 'static': 512, 'probe_up': 2048, 'probe_down': 2048}
def bake(layer, which):
    targets = [probes[layer]] if layer in probes else layers[layer]; w, h = SIZE[layer]
    if QUICK: w, h = max(180, w // 4), max(112, h // 4)
    im = D.images.new(f'{layer}-{which}', w, h, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
    for m in {s.material for o in targets for s in o.material_slots}:
        t = m.node_tree; n = t.nodes.get('BAKE') or t.nodes.new('ShaderNodeTexImage'); n.name = 'BAKE'; n.image = im; t.nodes.active = n
        uv = t.nodes.get('BAKEUV') or t.nodes.new('ShaderNodeUVMap'); uv.name = 'BAKEUV'
    for o in targets: o.data.uv_layers.active = o.data.uv_layers['Light']
    S.cycles.samples = 48 if QUICK else SAMPLES[layer]; only(targets); t0 = time.time()
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'INDIRECT'} if which == 'sun' else {'DIRECT', 'INDIRECT'}, margin=6, margin_type='EXTEND', use_clear=True)
    px = np.empty(w * h * 4, 'f'); im.pixels.foreach_get(px); px = px.reshape(h, w, 4)[::-1, :, :3]; np.save(f'{OUT}/{layer}-{which}.npy', px.astype('float16')); D.images.remove(im); print('BAKED', layer, which, round(time.time() - t0, 1), 's mean', px.mean((0, 1)).round(3))
for which in ('day', 'sun', 'night'):
    setup(which)
    for layer in SIZE:
        if not ONLY or layer in ONLY: bake(layer, which)

# the model itself, without the bake's helpers
for m in D.materials:
    if m.node_tree:
        for k in ('BAKE', 'BAKEUV'):
            if m.node_tree.nodes.get(k): m.node_tree.nodes.remove(m.node_tree.nodes[k])
for name, s in glow.items(): s.default_value = 1
for o in [*probes.values(), sun, *lamps]: D.objects.remove(o)
for o in D.objects:
    if 'Light' in o.data.uv_layers: o.data.uv_layers.active_index = 0; o.data.uv_layers['UVMap'].active_render = True
    for k in list(o.keys()): del o[k]
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=f'{OUT}/house-raw.glb', export_format='GLB', export_gpu_instances=False, export_animations=False, export_yup=True, export_image_format='AUTO', export_extras=False, export_vertex_color='MATERIAL')
json.dump({'floor': FLOOR, 'terrain': TERRAIN, 'probe': PROBE, 'sun': [SUN.x, SUN.z, -SUN.y]}, open(f'{OUT}/house-raw.json', 'w'))
print('EXPORTED', round(os.path.getsize(f'{OUT}/house-raw.glb') / 1e6, 1), 'MB')
