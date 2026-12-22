"""Builds the crew: one rigged, dressed human per look, exported as people/<look>.glb.

  blender -b --python people.py -- <work folder> [look ...]

Needs the MPFB extension with the MakeHuman packs listed in office3d/assets/CREDITS.txt.
Everybody is clothed before anything is rendered or exported.
"""
import bpy, sys, os, glob, json, importlib, random, math, re
import numpy as np
from mathutils import Matrix, Vector, Quaternion
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cast import CAST

work, wanted = os.path.abspath(sys.argv[sys.argv.index('--') + 1]), sys.argv[sys.argv.index('--') + 2:]
here = os.path.dirname(os.path.abspath(__file__))
LIBRARY = os.path.join(here, '..', '..', 'assets', 'characters', 'AnimationLibrary_Godot_Standard.gltf')
os.makedirs(work + '/people', exist_ok=True); os.makedirs(work + '/tex', exist_ok=True)
addon = next(k for k in bpy.context.preferences.addons.keys() if 'mpfb' in k)
service = lambda n: importlib.import_module(f'{addon}.services.{n.lower()}').__dict__[n]
Human, Targets, Places = service('HumanService'), service('TargetService'), service('LocationService')
TOPS = {'toigo_fisherman_sweater', 'namuhekam_male_polo_shirt', 'toigo_basic_tucked_t-shirt'}
DATA, OWN = Places.get_user_data(), Places.get_mpfb_data('targets')
C = bpy.context

NAMES = {'pelvis': 'Pelvis', 'upperarm': 'UpperArm', 'hand': 'Hand', 'thigh': 'Thigh', 'foot': 'Foot'}
def rename(n):
    base, _, side = n.rpartition('_')
    if n == 'pelvis': return 'Pelvis'
    return f'{NAMES[base]}_{side.upper()}' if base in NAMES else n
# project bone -> library bone, for the limbs that must match the library's T-pose
def library_bone(n):
    m = re.fullmatch(r'(index|middle|ring|pinky|thumb)_0(\d)_([lr])', n)
    if m: return f"DEF-{'' if m[1] == 'thumb' else 'f_'}{m[1]}.0{m[2]}.{m[3].upper()}"
    m = re.fullmatch(r'(UpperArm|lowerarm|Hand|Thigh|calf)_([lrLR])', n)
    if m: return 'DEF-' + {'UpperArm': 'upper_arm', 'lowerarm': 'forearm', 'Hand': 'hand', 'Thigh': 'thigh', 'calf': 'shin'}[m[1]] + '.' + m[2].upper()

def material_file(kind, name):
    found = sorted(glob.glob(f'{DATA}/{kind}/{name}/*.mhmat')); return found[0] if found else None
def parse(path):
    info = {}
    for line in open(path, encoding='utf-8', errors='replace'):
        p = line.strip().split(None, 1)
        if len(p) == 2 and p[0].endswith('Texture'): info[p[0]] = os.path.join(os.path.dirname(path), os.path.basename(p[1]))
    return info
def srgb(h): return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])

def texture(path, size, key, tint=None, gray=0., gain=1., normal=False, alpha=False):
    """Resize and optionally dye a texture. `gray` removes the original colour before dyeing."""
    im = bpy.data.images.load(path)
    scale = min(1, size / max(im.size))
    if scale < 1: im.scale(max(1, round(im.size[0] * scale)), max(1, round(im.size[1] * scale)))
    w, h = im.size; px = np.empty(w * h * 4, 'f'); im.pixels.foreach_get(px); px = px.reshape(-1, 4)
    if tint and not normal:
        rgb = px[:, :3]; lum = rgb @ np.array([.3, .59, .11], 'f'); mean = float(lum[px[:, 3] > .5].mean()) if (px[:, 3] > .5).any() else .5
        flat = np.repeat((lum / max(mean, .05) * .78)[:, None], 3, 1)
        px[:, :3] = np.clip((rgb * (1 - gray) + flat * gray) * srgb(tint) * gain, 0, 1)
    elif gain != 1: px[:, :3] = np.clip(px[:, :3] * gain, 0, 1)
    out = bpy.data.images.new(key, w, h, alpha=alpha); out.pixels.foreach_set(px.ravel())
    out.filepath_raw = f"{work}/tex/{key}.{'png' if alpha else 'jpg'}"; out.file_format = 'PNG' if alpha else 'JPEG'
    C.scene.render.image_settings.quality = 88; out.save(); bpy.data.images.remove(im)
    if normal: out.colorspace_settings.name = 'Non-Color'
    return out

def paint(ob, name, color=None, normal=None, rough=.8, metal=0, alpha=None, base=None, strength=1.):
    ob.data.materials.clear(); m = bpy.data.materials.new(name); ob.data.materials.append(m)
    m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if base: b.inputs['Base Color'].default_value = (*(srgb(base) ** 2.2), 1)
    if color:
        n = t.nodes.new('ShaderNodeTexImage'); n.image = color; t.links.new(n.outputs[0], b.inputs['Base Color'])
        if alpha == 'mask':
            k = t.nodes.new('ShaderNodeMath'); k.operation = 'GREATER_THAN'; k.inputs[1].default_value = .4
            t.links.new(n.outputs[1], k.inputs[0]); t.links.new(k.outputs[0], b.inputs['Alpha'])
        elif alpha: t.links.new(n.outputs[1], b.inputs['Alpha'])
    if normal:
        n = t.nodes.new('ShaderNodeTexImage'); n.image = normal; k = t.nodes.new('ShaderNodeNormalMap'); k.inputs[0].default_value = strength
        t.links.new(n.outputs[0], k.inputs[1]); t.links.new(k.outputs[0], b.inputs['Normal'])
    m.use_backface_culling = False
    return m

def garment(body, kind, name, look, tint=None, gray=1., gain=1., rough=.85, size=1024, limit=7000, alpha=None):
    path = sorted(glob.glob(f'{DATA}/{kind}/{name}/*.mhclo'))[0]
    ob = Human.add_mhclo_asset(path, body, asset_type={'clothes': 'Clothes', 'hair': 'Hair', 'eyebrows': 'Eyebrows', 'eyelashes': 'Eyelashes', 'eyes': 'Eyes'}[kind], subdiv_levels=0, material_type='NONE')
    ob['limit'] = limit
    mh = material_file(kind, name) if kind != 'eyes' else f'{DATA}/eyes/materials/{look["eyes"]}.mhmat'
    info = parse(mh) if mh else {}
    key = f'{look["id"]}-{name}'
    exists = lambda k: info.get(k) and os.path.isfile(info[k])
    color = texture(info['diffuseTexture'], size, key, tint, gray, gain, alpha=bool(alpha)) if exists('diffuseTexture') else None
    bump = next((info[k] for k in ('normalmapTexture', 'bumpTexture') if exists(k) and re.search(r'nor|nrm', os.path.basename(info[k]), re.I)), None)
    normal = texture(bump, 512, key + '-n', normal=True) if bump and kind != 'hair' else None
    paint(ob, f'{kind} {name}', color, normal, rough, alpha=alpha, base=None if color else tint or '#777777')
    return ob

def target(body, path, weight):
    full = f'{OWN}/{path}.target.gz'
    if os.path.isfile(full): Targets.load_target(body, full, weight=weight)
    else: print('missing target', path)

def wrap(top, bottoms, gap=.02):
    """Lift a shirt clear of the trousers it hangs over."""
    for b in bottoms:
        m = top.modifiers.new('wrap', 'SHRINKWRAP'); m.target = b; m.wrap_method = 'NEAREST_SURFACEPOINT'; m.wrap_mode = 'OUTSIDE'; m.offset = gap
        group = top.vertex_groups.new(name='wrap'); reach = max((b.matrix_world @ v.co).z for v in b.data.vertices) + .02
        waist = [v.index for v in top.data.vertices if (top.matrix_world @ v.co).z < reach and abs((top.matrix_world @ v.co).x) < .24]
        group.add(waist, 1, 'REPLACE'); m.vertex_group = 'wrap'
        C.view_layer.objects.active = top; bpy.ops.object.modifier_move_to_index(modifier='wrap', index=0); bpy.ops.object.modifier_apply(modifier='wrap')
        top.vertex_groups.remove(top.vertex_groups['wrap'])

def cull(ob, covers, reach=.07, border=2):
    """Delete the faces of `ob` that sit under clothing, so nothing pokes through when it moves."""
    from mathutils.bvhtree import BVHTree
    trees = [BVHTree.FromPolygons([c.matrix_world @ v.co for v in c.data.vertices], [p.vertices[:] for p in c.data.polygons]) for c in covers]
    turn = ob.matrix_world.to_3x3(); hidden = np.zeros(len(ob.data.vertices), bool)
    for v in ob.data.vertices:
        at, n = ob.matrix_world @ v.co, (turn @ v.normal).normalized()
        hidden[v.index] = any(t.ray_cast(at - n * .02, n, reach + .02)[0] is not None for t in trees)
    import bmesh
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.verts.ensure_lookup_table()
    # keep a border of two rings, so collars and cuffs still have skin inside them
    keep = {v for v in bm.verts if not hidden[v.index]}
    for _ in range(border): keep |= {e.other_vert(v) for v in list(keep) for e in v.link_edges}
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not any(v in keep for v in f.verts)], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(ob.data); bm.free()

def crop_skin(body):
    """Keep only the skin that still shows. Whatever was painted under the clothes becomes one flat tone."""
    n = next(n for n in body.data.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE'); im = n.image; w, h = im.size; g = 4; W, H = w // g, h // g
    shown = np.zeros((H, W), bool); uv = body.data.uv_layers.active.data; body.data.calc_loop_triangles()
    for t in body.data.loop_triangles:
        a, b, c = (np.array(uv[i].uv) * (W, H) for i in t.loops); lo = np.maximum(np.floor(np.minimum(np.minimum(a, b), c)).astype(int) - 2, 0); hi = np.minimum(np.ceil(np.maximum(np.maximum(a, b), c)).astype(int) + 2, (W, H))
        shown[lo[1]:hi[1], lo[0]:hi[0]] = True
    px = np.empty(w * h * 4, 'f'); im.pixels.foreach_get(px); px = px.reshape(h, w, 4); mask = np.repeat(np.repeat(shown, g, 0), g, 1)
    px[:H * g, :W * g, :3][~mask] = px[:H * g, :W * g, :3][mask].mean(0); im.pixels.foreach_set(px.ravel()); im.save()

aim = {}
def pose(rig, meshes):
    """Stand everyone in the library's T-pose, bake that into the meshes, then give the bones the same
    world axes on every look. One set of retargeted clips then fits them all; only hip height differs."""
    if not aim:
        before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=LIBRARY)
        new = [o for o in bpy.data.objects if o not in before]; lib = next(o for o in new if o.type == 'ARMATURE')
        for tr in lib.animation_data.nla_tracks: tr.mute = True
        lib.animation_data.action = next(a for a in bpy.data.actions if a.name.startswith('A_TPose'))
        if lib.animation_data.action.slots: lib.animation_data.action_slot = lib.animation_data.action.slots[0]
        C.scene.frame_set(0); C.view_layer.update()
        aim.update({b.name: ((lib.matrix_world @ b.tail) - (lib.matrix_world @ b.head)).normalized() for b in lib.pose.bones})
        for o in new: bpy.data.objects.remove(o)
    turn, want = rig.matrix_world.to_3x3(), {}
    for b in rig.data.bones:  # parents first
        q = (rig.matrix_world @ b.matrix_local).to_quaternion(); s = library_bone(b.name)
        if s in aim: q = (turn @ (b.tail_local - b.head_local)).normalized().rotation_difference(aim[s]) @ q
        want[b.name] = q
        p = rig.pose.bones[b.name]; C.view_layer.update()
        m = q.to_matrix().to_4x4(); m.translation = rig.matrix_world @ p.head
        p.matrix = rig.matrix_world.inverted() @ m
    C.view_layer.update()
    shared = work + '/axes.json'  # taken from the first look ever built
    if not os.path.isfile(shared): json.dump({k: list(q) for k, q in want.items()}, open(shared, 'w'))
    axes = {k: Quaternion(q) for k, q in json.load(open(shared)).items()}
    for ob in meshes:
        C.view_layer.objects.active = ob; bpy.ops.object.modifier_apply(modifier='Rig')
    bpy.ops.object.select_all(action='DESELECT'); rig.select_set(True); C.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='POSE'); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode='EDIT')
    back = rig.matrix_world.inverted()
    for b in rig.data.edit_bones: b.use_connect = False
    heads = {b.name: rig.matrix_world @ b.head for b in rig.data.edit_bones}
    for b in rig.data.edit_bones:
        m = axes[b.name].to_matrix().to_4x4(); m.translation = heads[b.name]; b.matrix = back @ m
    bpy.ops.object.mode_set(mode='OBJECT')
    for ob in meshes: ob.modifiers.new('Rig', 'ARMATURE').object = rig

def build(look):
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
    r = random.Random(look['id'] + 'v1')
    macro = Targets.get_default_macro_info_dict(); macro.update({k: look[k] for k in ('gender', 'age', 'muscle', 'weight', 'height') if k in look})
    macro.update(proportions=.72, cupsize=.42, firmness=.6); macro['race'] = dict(zip(('asian', 'caucasian', 'african'), look['race']))
    body = Human.create_human(macro_detail_dict=macro, detailed_helpers=True, extra_vertex_groups=True); body.name = look['id']
    for group, pairs in {'nose': ['nose-hump', 'nose-width1', 'nose-point', 'nose-scale-vert'], 'chin': ['chin-width', 'chin-prominent', 'chin-height'],
                         'mouth': ['mouth-scale-horiz', 'mouth-lowerlip-volume', 'mouth-upperlip-volume'], 'cheek': [], 'eyebrows': []}.items():
        for p in pairs:
            w = r.uniform(-.45, .45); full = f"{OWN}/{group}/{p}-{'incr' if w > 0 else 'decr'}.target.gz"
            if os.path.isfile(full): Targets.load_target(body, full, weight=abs(w))
    target(body, 'mouth/mouth-angles-up', .35 + r.random() * .25)
    rig = Human.add_builtin_rig(body, 'game_engine'); rig.name = 'Rig'
    parts = [garment(body, 'eyes', 'low-poly', look, rough=.08, size=256)]
    parts += [garment(body, 'eyebrows', look['brows'], look, look['hair'][1], 1., .55, size=256, alpha='blend'),
              garment(body, 'eyelashes', 'eyelashes02', look, '#141010', 1., .3, size=256, alpha='blend')]
    if look['hair'][0]: parts.append(garment(body, 'hair', look['hair'][0], look, look['hair'][1], look['hair'][2] if len(look['hair']) > 2 else 1., 1.25, .55, limit=9000, alpha='mask'))
    for name, tint, opt in look['wear']: parts.append(garment(body, 'clothes', name, look, tint, **opt))
    skin = parse(material_file('skins', look['skin']))['diffuseTexture']
    paint(body, 'skin', texture(skin, 2048, look['id'] + '-skin', gain=look.get('light', 1)), rough=.52)
    for ob in [body, *parts]:
        for m in list(ob.modifiers):
            if m.type in ('ARMATURE', 'SUBSURF'): ob.modifiers.remove(m)
        bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); C.view_layer.objects.active = ob
        ob.hide_set(False); bpy.ops.object.convert(target='MESH')
        tris = sum(len(p.vertices) - 2 for p in ob.data.polygons); limit = ob.get('limit', 99999)
        if tris > limit:
            d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = limit / tris; bpy.ops.object.modifier_apply(modifier='d')
        bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
        ob.data.shape_keys and ob.shape_key_clear()
        world = ob.matrix_world.copy(); ob.parent = None; ob.matrix_world = world
        ob.modifiers.new('Rig', 'ARMATURE').object = rig; ob.parent = rig
        print('PART', look['id'], ob.name, sum(len(p.vertices) - 2 for p in ob.data.polygons), len(ob.vertex_groups))
    clothes = [o for o in parts if o.material_slots[0].name.startswith('clothes') and 'glasses' not in o.material_slots[0].name]
    tops = [o for o in clothes if any(t in o.material_slots[0].name for t in TOPS)]; bottoms = [o for o in clothes if 'pants' in o.material_slots[0].name]
    for t in tops: wrap(t, bottoms)
    cull(body, clothes); crop_skin(body)
    for b in bottoms:
        if tops: cull(b, tops, .1, 1)
    for ob in [body, *parts]:
        for p in ob.data.polygons: p.use_smooth = True
    for b in rig.data.bones: b.name = rename(b.name)
    # drop groups that are not bones; the renaming above follows into the meshes' groups
    for ob in [body, *parts]:
        for g in list(ob.vertex_groups):
            if g.name not in rig.data.bones: ob.vertex_groups.remove(g)
    low = min((ob.matrix_world @ v.co).z for ob in [body, *parts] for v in ob.data.vertices)
    rig.location.z -= low; C.view_layer.update()
    pose(rig, [body, *parts])
    return rig, [body, *parts]

def export(look, rig, meshes):
    bpy.ops.object.select_all(action='DESELECT')
    for o in [rig, *meshes]: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=f"{work}/people/{look['id']}.glb", export_format='GLB', use_selection=True, export_animations=False, export_skins=True,
        export_rest_position_armature=False, export_image_format='AUTO', export_yup=True, export_morph=False, export_def_bones=False, export_tangents=False, export_extras=False)

for look in CAST:
    if wanted and look['id'] not in wanted: continue
    rig, meshes = build(look); export(look, rig, meshes)
    print('DONE', look['id'], round(os.path.getsize(f"{work}/people/{look['id']}.glb") / 1e6, 2), 'MB')
