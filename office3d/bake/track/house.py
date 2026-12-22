"""Builds Track House, the Pixel Office environment, from the plan in track-layout.mjs.

  blender -b --python house.py -- <plan.json> <art folder> <output .blend>

The art folder holds the CC0 Poly Haven downloads (m/<model>/, t/<texture>_*.jpg) and s/ the shoes;
see office3d/assets/CREDITS.txt. bake.py lights the result and writes the files the page loads.
"""
import bpy, sys, os, json, math, random, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shapes import *
from shapes import C
plan_file, ART, OUT = [os.path.abspath(p) for p in sys.argv[sys.argv.index('--') + 1:][:3]]
PLAN = json.load(open(plan_file)); bpy.ops.wm.read_factory_settings(use_empty=True)
ROOM = {r['id']: r for r in PLAN['ROOMS']}; SEATS = PLAN['SEATS']; POD = PLAN['POD']
R = random.Random(20261221); OUTER, INNER = PLAN['STADIUM']['outer'], PLAN['STADIUM']['inner']
C.scene.render.image_settings.quality = 88; os.makedirs(ART + '/out', exist_ok=True)

# ---------------------------------------------------------------- materials
def srgb(h): return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
def lin(h): return tuple(srgb(h) ** 2.2) + (1,)
def dyed(name, tint, gray, size, contrast=1.):
    """A copy of a texture pulled to one average colour, so rooms share a palette."""
    im = bpy.data.images.load(f'{ART}/t/{name}_Diffuse.jpg'); im.scale(size, size); px = np.empty(size * size * 4, 'f'); im.pixels.foreach_get(px); px = px.reshape(-1, 4)
    if tint:
        rgb = px[:, :3]; mean = rgb.mean(0); lum = (rgb @ np.array([.3, .59, .11], 'f'))[:, None]; m = lum.mean()
        own = rgb / np.maximum(mean, .03); flat = lum / max(m, .03); k = own * (1 - gray) + flat * gray
        px[:, :3] = np.clip(srgb(tint) * (1 + (k - 1) * contrast), 0, 1)
    key = f"{name}-{(tint or '#raw')[1:]}"; out = bpy.data.images.new(key, size, size); out.pixels.foreach_set(px.ravel()); out.filepath_raw = f'{ART}/out/{key}.jpg'; out.file_format = 'JPEG'; out.save(); bpy.data.images.remove(im); return out
MATS = {}
def mat(name, color='#ffffff', rough=.6, metal=0., tex=None, tile=1., gray=.6, size=1024, bump=.6, contrast=1., emit=None, power=1., alpha=None):
    m = bpy.data.materials.new(name); MATS[name] = m; m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; m['tile'] = tile
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; b.inputs['Base Color'].default_value = lin(color)
    if tex:
        n = t.nodes.new('ShaderNodeTexImage'); n.image = dyed(tex, color if color != '#ffffff' else None, gray, size, contrast); t.links.new(n.outputs[0], b.inputs['Base Color'])
        if bump:
            n = t.nodes.new('ShaderNodeTexImage'); im = bpy.data.images.load(f'{ART}/t/{tex}_nor_gl.jpg', check_existing=True)
            if im.size[0] > 1024: im.scale(1024, 1024); im.filepath_raw = f'{ART}/out/{tex}-n.jpg'; im.file_format = 'JPEG'; im.save()
            n.image = im; im.colorspace_settings.name = 'Non-Color'; k = t.nodes.new('ShaderNodeNormalMap'); k.inputs[0].default_value = bump; t.links.new(n.outputs[0], k.inputs[1]); t.links.new(k.outputs[0], b.inputs['Normal'])
    if emit: b.inputs['Emission Color'].default_value = lin(emit); b.inputs['Emission Strength'].default_value = power
    if alpha is not None: b.inputs['Alpha'].default_value = alpha; m.surface_render_method = 'BLENDED'
    m.use_backface_culling = False; return name

TERRAZZO = mat('Terrazzo', '#ddd6ca', .56, tex='terrazzo_tiles', tile=2.4, gray=.15, size=2048, contrast=.9, bump=.25)
TRACK = mat('Track', '#c65a40', .86, tex='rubberized_track', tile=1.6, gray=.75, bump=.9, contrast=.9)
LINE = mat('Line', '#f4efe6', .7)
CONCRETE = mat('Concrete', '#cfcac1', .8, tex='concrete_floor_02', tile=3., gray=.7, contrast=.6)
PLASTER = mat('Plaster', '#f0ece4', .85, tex='white_plaster_rough_01', tile=2., gray=.8, contrast=.5, bump=.35)
ASH = mat('Ash', '#cfae86', .48, tex='white_oak_veneer', tile=1.2, gray=.35, contrast=1.1, bump=.35)
OAK = mat('Oak floor', '#b98f63', .5, tex='rectangular_parquet', tile=2., gray=.3, contrast=1.1, bump=.5)
WALNUT = mat('Walnut', '#6b4731', .42, tex='fine_grained_wood', tile=1.2, gray=.4, contrast=1.)
STEEL = mat('White steel', '#f2f1ee', .38)
BLACK = mat('Black', '#1d1f22', .45)
GRAPHITE = mat('Graphite', '#33373d', .5, .35)
BRASS = mat('Brass', '#c89a55', .3, 1.)
CHROME = mat('Chrome', '#c9ccd0', .16, 1.)
MARBLE = mat('Marble', '#e6e1da', .42, tex='marble_01', tile=1.4, gray=.6, contrast=.9, bump=0)
SAGE = mat('Sage wool', '#8d9f7f', .95, tex='curly_teddy_natural', tile=.55, gray=1., contrast=.8, bump=1.2)
SAND = mat('Sand wool', '#cdbb9d', .95, tex='curly_teddy_natural', tile=.55, gray=1., contrast=.8, bump=1.2)
LILAC = mat('Lilac wool', '#a39bb4', .95, tex='curly_teddy_natural', tile=.55, gray=1., contrast=.8, bump=1.2)
BLUSH = mat('Blush wool', '#cf9a8b', .95, tex='curly_teddy_natural', tile=.55, gray=1., contrast=.8, bump=1.2)
MOSSFELT = mat('Moss felt', '#55694a', .95, tex='poly_wool_herringbone', tile=.5, gray=.9, bump=.8)
CORALFELT = mat('Coral felt', '#c9573f', .95, tex='poly_wool_herringbone', tile=.5, gray=.9, bump=.8)
INKFELT = mat('Ink felt', '#3b4350', .95, tex='poly_wool_herringbone', tile=.5, gray=.9, bump=.8)
LEATHER = mat('Cognac leather', '#96562f', .5, tex='fabric_leather_02', tile=.6, gray=.6, bump=.6)
CORK = mat('Studio floor', '#d9d6d0', .45)
RESIN = mat('Engine floor', '#4a525c', .32)
GRAVEL = mat('Gravel', '#bdb3a1', .95, tex='concrete_floor_02', tile=.8, gray=.8, contrast=1.6, bump=1.2)
SOIL = mat('Soil', '#3a2c21', 1.)
MOSS = mat('Moss', '#5d7440', 1., tex='curly_teddy_natural', tile=.5, gray=1., contrast=1.5, bump=1.5)
GROUND = mat('Ground', '#86935f', 1., tex='curly_teddy_natural', tile=3.2, gray=1., contrast=1.7, bump=1.2)
BED = mat('Pool bed', '#2c3a3a', .9)
BARK = mat('Bark', '#7d6a57', .95, tex='moss_wood', tile=.6, gray=.8, bump=1.)
LEAF = mat('Leaf', '#90a24f', .6); LEAF2 = mat('Leaf light', '#b5b661', .6)
NEEDLE = mat('Needles', '#4a6650', .95); NEEDLE2 = mat('Needles light', '#6f8a63', .95)
GLASS = mat('Glass', '#dfeeea', .06, alpha=.14)
WATER = mat('Water', '#23383a', .05)
WARM = mat('Light warm', '#ffffff', .5, emit='#ffd9a8', power=5.)
HALO = mat('Light halo', '#ffffff', .5, emit='#fff0dc', power=6.)
COOL = mat('Light cool', '#ffffff', .5, emit='#a9d4ff', power=4.)
JARVIS = mat('Light jarvis', '#ffffff', .5, emit='#38d3f5', power=5.)
RINGS = {'HQ': mat('Ring HQ', '#ffffff', .5, emit='#ff9c57', power=5.), 'Agents': mat('Ring Agents', '#ffffff', .5, emit='#a994ff', power=5.), 'LacedupBot': mat('Ring Bots', '#ffffff', .5, emit='#ff86bd', power=5.)}
RED = mat('Signal red', '#d23a2c', .35)

def rug(m, c, r, y=.016): disc(m, c, r - .015, y, 'static', 72); lathe(m, [(r, 0), (r, y * .7), (r - .015, y)], c, 0, 72)
def yawed(at, yaw, dx, dz): return (at[0] + math.cos(yaw) * dx + math.sin(yaw) * dz, at[1] - math.sin(yaw) * dx + math.cos(yaw) * dz)
SCREENS = []
def screen(name, at, yaw, w, h, tilt=0., case=BLACK):
    """A thin panel whose picture the page draws. yaw is the way it looks."""
    M = Matrix.Translation(at) @ Matrix.Rotation(yaw, 4, 'Y') @ Matrix.Rotation(tilt, 4, 'X')
    if case: box(case, (w + .024, h + .024, .022), tuple(M @ Vector((0, 0, -.013))), yaw, .005, tilt=tilt)
    SCREENS.append((name, [tuple(M @ Vector(p)) for p in ((-w / 2, -h / 2, .0005), (w / 2, -h / 2, .0005), (w / 2, h / 2, .0005), (-w / 2, h / 2, .0005))]))

# ---------------------------------------------------------------- pieces that repeat
KINDS, PLACED = {}, []
def kind(name, make):
    """Build once around the origin; every copy after that is an instance."""
    saved = dict(Batch.all); Batch.all.clear(); make(); obs = []
    for (m, _), b in Batch.all.items():
        ob = mesh_object(f'{name}.{m}', b.v, b.f, scaled(b, m), MATS[m]); obs.append(ob)
    Batch.all.clear(); Batch.all.update(saved); return register(name, obs)
def scaled(b, m): k = MATS[m].get('tile', 1.); return [(u / k, v / k) for u, v in b.uv]
def register(name, obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    C.view_layer.objects.active = obs[0]
    if len(obs) > 1: bpy.ops.object.join()
    ob = C.view_layer.objects.active; ob.name = ob.data.name = 'kind ' + name; KINDS[name] = ob; ob.hide_render = True; ob.hide_set(True); return ob
def put(name, x, z, y=0., yaw=0., s=1.): PLACED.append((name, x, y, z, yaw, s))

def haven(name, tris, rename=None, size=1., pick=None, tex=512, drop=()):
    """A Poly Haven model, thinned to a triangle budget and stood on the origin."""
    for o in KINDS.values(): o.hide_set(True)
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f'{ART}/m/{name}/{name}.gltf')
    new = [o for o in bpy.data.objects if o not in before]; ms = [o for o in new if o.type == 'MESH']
    if pick is not None: ms = [sorted(ms, key=lambda o: o.name)[i] for i in pick]
    for o in ms: w = o.matrix_world.copy(); o.parent = None; o.data.transform(w); o.matrix_world = Matrix()
    for o in new:
        if o not in ms: bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in ms: o.select_set(True)
    C.view_layer.objects.active = ms[0]; len(ms) > 1 and bpy.ops.object.join(); ob = ms[0]; me = ob.data
    n = sum(len(p.vertices) - 2 for p in me.polygons)
    if n > tris: d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = tris / n; bpy.ops.object.modifier_apply(modifier='d')
    v = np.empty(len(me.vertices) * 3, 'f'); me.vertices.foreach_get('co', v); v = v.reshape(-1, 3)
    lo, hi = v.min(0), v.max(0); v -= [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]; v *= size; me.vertices.foreach_set('co', v.ravel()); me.update()
    for m in me.materials:
        for nd in m.node_tree.nodes:
            if nd.type == 'TEX_IMAGE' and nd.image and nd.image.size[0] > tex: nd.image.scale(tex, tex); nd.image.pack()
    return register(rename or name, [ob])

def chair(m):
    # a one-piece shell on a four-star base
    prof = [(.23, .455), (.2, .447), (.1, .432), (-.05, .43), (-.15, .445), (-.2, .49), (-.225, .58), (-.245, .7), (-.255, .8), (-.25, .835)]
    wide = [.215, .222, .232, .235, .232, .225, .215, .205, .18, .15]; bm = bmesh.new(); rows = []
    for (z, y), w in zip(prof, wide):
        back = max(0, (y - .5) / .35)
        rows.append([(w * k, y + .035 * k * k * (1 - back), z + .06 * k * k * back) for k in (-1, -.8, -.5, 0, .5, .8, 1)])
    grid(bm, rows, [i * .1 for i in range(11)], [i * .08 for i in range(8)]); finish(bm, False)
    geo = bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=.028); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True, smooth=.6); Batch.of(m).add(finish(bm))
    cylinder(CHROME, .024, .3, (0, 0), .12, 12); cylinder(BLACK, .05, .03, (0, 0), .41, 14)
    for i in range(5):
        a = i * 72 + 18; p = polar((0, 0), .27, a); tube(CHROME, [(0, .125, 0), (p[0] * .6, .1, p[1] * .6), (p[0], .062, p[1])], .014, 6); lathe(BLACK, [(0, 0), (.022, .006), (.028, .028), (.022, .05), (0, .056)], p, 0, 10)
for n, m in (('chair coral', CORALFELT), ('chair moss', MOSSFELT), ('chair ink', INKFELT), ('chair leather', LEATHER)): kind(n, lambda m=m: chair(m))
def keyboard():
    box(STEEL, (.36, .012, .125), (0, .008, 0), bevel=.004)
    for r in range(4):
        for i in range(12): box(LINE if (r + i) % 9 else CORALFELT, (.0245, .006, .0245), (-.148 + i * .0269 + r * .0015, .017, -.042 + r * .0275), bevel=0)
    box(LINE, (.15, .006, .0245), (0, .017, .068 - .0), bevel=0)
kind('keyboard', keyboard)
kind('mouse', lambda: lathe(STEEL, [(.03, 0), (.032, .012), (.022, .027), (0, .031)], (0, 0), 0, 14))
def mug(m):
    lathe(m, [(0, .004), (.032, 0), (.037, .02), (.039, .088), (.036, .09), (.033, .02), (0, .014)], (0, 0), 0, 18); cylinder(SOIL, .034, .004, (0, 0), .07, 14, 0)
    tube(m, [(.036, .07, 0), (.058, .066, 0), (.062, .045, 0), (.053, .026, 0), (.036, .022, 0)], .0055, 6)
CERAMIC = mat('Ceramic cream', '#efe6d6', .3); CERAMIC2 = mat('Ceramic coral', '#cf6549', .3); CERAMIC3 = mat('Ceramic green', '#61785c', .3)
for i, m in enumerate((CERAMIC, CERAMIC2, CERAMIC3)): kind(f'mug {i}', lambda m=m: mug(m))
def monitor_stand(): box(STEEL, (.2, .012, .15), (0, .006, -.05), bevel=.004); box(STEEL, (.035, .3, .014), (0, .16, -.075), bevel=.004)
kind('stand', monitor_stand)
def leaves(m, k, spread, length, seed, base=(0, 0, 0), droop=.5, width=.35, layer='static'):
    """Real leaf shapes: two bent triangles pairs each, no cut-out textures."""
    r = random.Random(seed); bm = bmesh.new()
    for _ in range(k):
        d = Vector((r.gauss(0, 1), r.gauss(0, .75), r.gauss(0, 1))).normalized() * (r.random() ** .45); p = Vector(base) + Vector((d.x * spread[0], d.y * spread[1], d.z * spread[2]))
        a = r.random() * 6.283; o = (Vector((math.cos(a), -droop * r.random() + .1, math.sin(a))) + d * .8).normalized(); s = o.cross(Vector((0, 1, 0))).normalized() * length * width; n = s.cross(o).normalized() * length * .18; L = length * r.uniform(.7, 1.2)
        q = [bm.verts.new(p), bm.verts.new(p + o * L * .5 + s - n), bm.verts.new(p + o * L), bm.verts.new(p + o * L * .5 - s - n), bm.verts.new(p + o * L * .5)]
        for t in ((0, 1, 4), (1, 2, 4), (4, 2, 3), (0, 4, 3)): bm.faces.new([q[i] for i in t])
    bm.normal_update(); Batch.of(m, layer).add(bm)

def conifer(seed, high):
    r = random.Random(seed); tube(BARK, [(0, -.3, 0), (.02, high * .5, .02), (0, high * .97, 0)], .055 * high ** .8, 6, taper=.12)
    for m, share in ((NEEDLE, 1), (NEEDLE2, .42)):
        bm = bmesh.new(); whorls = int(9 + high * 1.1)
        for w in range(whorls):
            t = w / whorls; y = high * (.13 + .87 * t); reach = high * .235 * (1 - t) ** .78 * r.uniform(.82, 1.12) + .05
            for i in range(int(4 + 4.2 * (1 - t))):
                if r.random() > share: continue
                a = r.random() * 6.283; o = Vector((math.cos(a), 0, math.sin(a))); s = Vector((-o.z, 0, o.x)); sag = reach * r.uniform(.2, .42); root = Vector((0, y + r.uniform(-.1, .1), 0)); prev = None
                for j in range(4):  # feathered sprays along a drooping branch
                    u = (j + .5) / 4; c0 = root + o * reach * u - Vector((0, sag * u * u, 0)); wd = reach * .36 * (1 - u * .75); f = o * reach * .36
                    for sg in (-1, 1):
                        q = [bm.verts.new(c0 + Vector((0, .02, 0))), bm.verts.new(c0 + s * wd * sg + f * .7 - Vector((0, sag * .22, 0))), bm.verts.new(c0 + f)]; bm.faces.new(q if sg > 0 else q[::-1])
        Batch.of(m).add(finish(bm, False))
for i, h in enumerate((5.2, 7., 8.6)): kind(f'pine {i}', lambda i=i, h=h: conifer(i + 3, h))
# shade each tree like one soft volume instead of thousands of separate blades
def soften(name, centre):
    ob = KINDS[name]; me = ob.data; c = Vector(centre); ns = []
    for l in me.loops:
        v = me.vertices[l.vertex_index].co; ns.append(((v - Vector((0, 0, c.z * .55 + v.z * .5))).normalized() + Vector((0, 0, .35))).normalized())
    me.normals_split_custom_set(ns)
for i, h in enumerate((5.2, 7., 8.6)): soften(f'pine {i}', (0, 0, h * .4))

def shoe(name, folder, obj, image, mirror=False):
    before = set(bpy.data.objects); bpy.ops.wm.obj_import(filepath=f'{ART}/s/{folder}/{obj}'); ob = next(o for o in bpy.data.objects if o not in before); me = ob.data
    ob.data.transform(ob.matrix_world); ob.matrix_world = Matrix(); bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.x < 0], context='VERTS'); bm.to_mesh(me); bm.free()
    n = sum(len(p.vertices) - 2 for p in me.polygons); C.view_layer.objects.active = ob; ob.select_set(True)
    if n > 1700: d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = 1700 / n; bpy.ops.object.modifier_apply(modifier='d')
    v = np.empty(len(me.vertices) * 3, 'f'); me.vertices.foreach_get('co', v); v = v.reshape(-1, 3); lo, hi = v.min(0), v.max(0); k = .3 / (hi[1] - lo[1]); v = (v - [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]) * k; me.vertices.foreach_set('co', v.ravel())
    me.materials.clear(); m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = .55; i = t.nodes.new('ShaderNodeTexImage'); i.image = image; t.links.new(i.outputs[0], b.inputs['Base Color']); me.materials.append(m); me.shade_smooth(); return register(name, [ob])
def shoe_paint(folder, file, tint, gray):
    im = bpy.data.images.load(f'{ART}/s/{folder}/{file}'); im.scale(512, 512); px = np.empty(512 * 512 * 4, 'f'); im.pixels.foreach_get(px); px = px.reshape(-1, 4); rgb = px[:, :3]
    sat = (rgb.max(1) - rgb.min(1))[:, None]; lum = rgb.max(1)[:, None]
    if tint: k = np.clip(sat * 2.2, 0, 1) * gray if gray < 1 else 1; px[:, :3] = np.clip(rgb * (1 - k) + (srgb(tint) * (.35 + .8 * lum)) * k, 0, 1)
    px[:, 3] = 1; o = bpy.data.images.new(f'shoe-{folder}-{(tint or "#raw")[1:]}', 512, 512); o.pixels.foreach_set(px.ravel()); o.filepath_raw = f'{ART}/out/{o.name}.jpg'; o.file_format = 'JPEG'; o.save(); return o
SHOES = []
for i, tint in enumerate((None, '#2f6fd0', '#3f8a55', '#e0a52f', '#7a59c2', '#e9e4da', '#2b2d33')): SHOES.append(shoe(f'kick {i}', 'kicks', 'sneakers.obj', shoe_paint('kicks', 'sneaker_brown_diffuse.PNG', tint, .98)).name[5:])
SHOES.append(shoe('runner', 'runner', 'runningshoes.obj', shoe_paint('runner', 'runningshoes.png', None, 0)).name[5:])
for o in KINDS.values(): o.hide_set(True)

haven('desk_lamp_arm_01', 3800, 'lamp', .62); haven('potted_plant_04', 3000, 'small plant', 1.1); haven('office_notepads', 660, 'notepads', pick=[0, 1, 2]); haven('classic_laptop', 3500, 'laptop', .55)
haven('mid_century_lounge_chair', 5200, 'lounge chair', .8, tex=1024); haven('pachira_aquatica_01', 5000, 'pachira', pick=[2, 6], tex=1024); haven('calathea_orbifolia_01', 6500, 'calathea', pick=[0, 1], tex=512)
haven('potted_plant_02', 11000, 'floor plant', tex=512); haven('bar_chair_round_01', 3200, 'stool', .86); haven('Camera_01', 6000, 'camera'); haven('croissant', 900, 'croissant'); haven('ceramic_vase_02', 1400, 'vase 0'); haven('ceramic_vase_04', 1400, 'vase 1')
haven('wooden_bowl_01', 1200, 'bowl'); haven('namaqualand_boulder_02', 2600, 'boulder 0', tex=1024); haven('namaqualand_boulder_05', 2200, 'boulder 1', tex=1024)
haven('rock_moss_set_01', 2600, 'moss rock 0', pick=[0], tex=1024); haven('rock_moss_set_01', 2600, 'moss rock 1', pick=[2], tex=1024); haven('fern_02', 800, 'fern', pick=[0], tex=512); haven('shrub_02', 2000, 'shrub', pick=[0], tex=512); haven('boombox', 2500, 'boombox', .6); haven('football', 1100, 'football', .8); haven('throw_pillows_01', 1800, 'pillow', pick=[0])

# ---------------------------------------------------------------- the building
def rise(x, z): return max(0., min(1., .5 - ((x - 18) * .6 + (z - 12) * .8) / 30.4))  # tall at the back, low where the camera looks in
def ease(t): return t * t * (3 - 2 * t)
CENTRES = ((12, 12), (24, 12)); track = lambda r, step=3.: stadium(r, *CENTRES, step=step, run=1.)
flat = lambda r, step=3.: [(p[0], p[1]) for p, _, _ in track(r, step)]
polygon(TERRAZZO, flat(INNER + .02), 0.)
band(TRACK, track(OUTER), track(INNER), 0.); band(TERRAZZO, track(OUTER + .32), track(OUTER), 0.)
for r in (INNER + .04, INNER + .77, INNER + 1.5, OUTER - .04): band(LINE, track(r + .025), track(r - .025), .004)
sweep(CONCRETE, [(0, -.03), (0, -.42), (-.5, -.55), (-.5, -.03), (-.35, 0), (-.02, 0)], track(OUTER + .32), loop=True)
sweep(WARM, [(-.06, -.44), (-.06, -.47), (-.12, -.47), (-.12, -.44)], track(OUTER + .32), loop=True)
for rr in (4.3, 4.42): disc(BRASS, (18.6, 11.6), rr, .003, inner=rr - .02, segs=96)
for i in range(48): a = i * 7.5; disc(TRACK if i % 2 else MOSSFELT, polar((18.6, 11.6), 3.6, a), .045, .003, segs=12)
for a, b in (((13.6, 8.1), (15.2, 9.0)), ((22.0, 14.3), (23.2, 15.4)), ((22.6, 10.0), (24.2, 8.6)), ((14.9, 14.0), (12.4, 15.4))):
    d = Vector((b[0] - a[0], b[1] - a[1])).normalized()
    for k in (-.5, 0, .5): n = (-d.y * k * .3, d.x * k * .3); w = (-d.y * .02, d.x * .02); polygon(TRACK, [(a[0] + n[0] + w[0], a[1] + n[1] + w[1]), (b[0] + n[0] + w[0], b[1] + n[1] + w[1]), (b[0] + n[0] - w[0], b[1] + n[1] - w[1]), (a[0] + n[0] - w[0], a[1] + n[1] - w[1])], .003)
# staggered start and lane numbers near the entrance
for i in range(3):
    lane = INNER + .4 + i * .73; a = 8 + i * 5.
    fr = arc(CENTRES[1], lane, a, a + .4, 1); band(LINE, [(polar(CENTRES[1], lane + .33, a), 0, 0), (polar(CENTRES[1], lane + .33, a + .35), 0, 0)], [(polar(CENTRES[1], lane - .33, a), 0, 0), (polar(CENTRES[1], lane - .33, a + .35), 0, 0)], .005, loop=False)
band(LINE, [((18.0, 21.45), 0, 0), ((18.09, 21.45), 0, 0)], [((18.0, 23.55), 0, 0), ((18.09, 23.55), 0, 0)], .005, loop=False)
for i in range(4):  # finish-line checks on the front straight
    for j in range(14):
        if (i + j) % 2: x, z = 18.25 + i * .15, 21.45 + j * .15; polygon(LINE, [(x, z), (x + .15, z), (x + .15, z + .15), (x, z + .15)], .005)

# glass skin, cut on a slope like a section model
peri = stadium(OUTER + .17, *CENTRES, step=5.6, run=1.2); N = len(peri); high = [(.42 + 3.0 * ease(rise(*p))) for p, _, _ in peri]
door = lambda p: p[0] > 35.3 and abs(p[1] - 12.5) < 1.15
for i in range(N):
    (a, na, _), (b, _, _) = peri[i], peri[(i + 1) % N]; ha, hb = high[i], high[(i + 1) % N]
    if not door(a): box(STEEL, (.13, ha, .035), (a[0], ha / 2, a[1]), -math.atan2(na[1], na[0]), .004)
    if door(a) or door(b): continue
    quad(GLASS, (a[0], .06, a[1]), (b[0], .06, b[1]), (b[0], hb - .03, b[1]), (a[0], ha - .03, a[1]), 'glass')
start = next(i for i in range(N) if door(peri[i - 1][0]) and not door(peri[i][0])); run = [peri[(start + i) % N] for i in range(N)]; hs = [high[(start + i) % N] for i in range(N)]
while door(run[-1][0]): run.pop(); hs.pop()
sweep(STEEL, [(-.075, -.05), (.075, -.05), (.075, .01), (-.075, .01)], [(p, n, h) for (p, n, _), h in zip(run, hs)])
sweep(STEEL, [(-.05, 0), (.05, 0), (.05, .06), (-.05, .06)], run)
for z in (11.35, 13.65): box(ASH, (.5, 2.7, .12), (35.75, 1.35, z), bevel=.01)
box(ASH, (.5, .16, 2.42), (35.75, 2.74, 12.5), bevel=.01); box(WARM, (.06, .015, 2.1), (35.75, 2.655, 12.5), bevel=0)
SCREENS.append(('sign', [(36.004, 2.68, 13.6), (36.004, 2.68, 11.4), (36.004, 2.8, 11.4), (36.004, 2.8, 13.6)]))

# the halo: one ribbon of light over the inside lane, on thin white posts
loop = track(INNER - .05, 2.5); cut = next(i for i in range(len(loop)) if rise(*loop[i][0]) > .47 >= rise(*loop[i - 1][0])); halo = [f for f in loop[cut:] + loop[:cut] if rise(*f[0]) > .47]
sweep(STEEL, [(-.07, 3.12), (.07, 3.12), (.07, 3.2), (-.07, 3.2)], halo); sweep(HALO, [(-.045, 3.105), (.045, 3.105), (.045, 3.119), (-.045, 3.119)], halo)
for i in [*range(0, len(halo), 9), len(halo) - 1]:
    p = halo[i][0]
    cylinder(STEEL, .032, 3.12, p, 0, 12, 0)
# the scoreboard hangs from it on the back straight
box(BLACK, (4.7, .92, .1), (18, 2.52, 2.62), bevel=.02); SCREENS.append(('board', [(15.72, 2.12, 2.675), (20.28, 2.12, 2.675), (20.28, 2.92, 2.675), (15.72, 2.92, 2.675)]))
for x in (16.2, 19.8): box(STEEL, (.04, .2, .04), (x, 3.04, 2.62), bevel=0)

def drum(room, wall_id, top=2.25, low=.95, floor=None, edge=STEEL):
    """A round glass room, also cut on a slope."""
    c, r = ROOM[room]['c'], ROOM[room]['r']; w = next(w for w in PLAN['WALLS'] if w['id'] == wall_id); k = (w['to'] - w['from']) / 6; fr = arc(c, r, w['from'], w['to'], 6)
    h = [low + (top - low) * ease(max(0, min(1, .5 - ((p[0] - c[0]) * .6 + (p[1] - c[1]) * .8) / (2 * r)))) for p, _, _ in fr]
    sweep(edge, [(-.03, 0), (.03, 0), (.03, .05), (-.03, .05)], arc(c, r, w['from'], w['to'], 4))
    for i, ((a, n, _), (b, _, _)) in enumerate(zip(fr, fr[1:])): quad(GLASS, (a[0], .05, a[1]), (b[0], .05, b[1]), (b[0], h[i + 1], b[1]), (a[0], h[i], a[1]), 'glass')
    sweep(edge, [(-.022, -.03), (.022, -.03), (.022, .006), (-.022, .006)], [(p, n, y) for (p, n, _), y in zip(fr, h)])
    for (p, n, _), y in ((fr[0], h[0]), (fr[-1], h[-1])): box(edge, (.05, y, .05), (p[0], y / 2, p[1]), -math.atan2(n[1], n[0]), 0)
    return c, r
def room_floor(m, c, r, rim=BRASS, y=.004): disc(m, c, r, y); disc(rim, c, r + .03, y + .001, inner=r)

# ---------------------------------------------------------------- desks
RUG = {'hq-a': SAGE, 'hq-b': SAND, 'agents': LILAC, 'bots': BLUSH}; CHAIR = {'hq-a': 'chair coral', 'hq-b': 'chair moss', 'agents': 'chair ink', 'bots': 'chair leather'}
for pod in PLAN['PODS']:
    c, seats = pod['c'], pod['seats']; n = len(seats); D0 = POD['desk']; rug(RUG[pod['id']], c, 2.36)
    lathe(ASH, [(.3, .7), (D0 - .03, .7), (D0, .715), (D0, .73), (D0 - .01, .74), (.3, .74), (.3, .7)], c, 0, 96); fluted(ASH, c, .46, 0, 360, .02, .7, .05); cylinder(BLACK, .44, .04, c, 0, 40)
    for a in range(0, 360, 90): p = polar(c, 1.08, a + pod['turn'] + 45); box(STEEL, (.04, .7, .04), (p[0], .35, p[1]), bevel=.006)
    lathe(PLASTER, [(.27, .74), (.31, .93), (.29, .935), (.27, .9), (0, .9)], c, 0, 32); cylinder(SOIL, .27, .02, c, .885, 24, 0); leaves(LEAF, 90, (.25, .16, .25), .2, pod['id'], (c[0], 1.02, c[1])); put('calathea', c[0], c[1], .9, R.random() * 6, .72)
    hoop = ring(c, .56, 4.); sweep(STEEL, [(-.02, 1.7), (.02, 1.7), (.02, 1.73), (-.02, 1.73)], hoop, loop=True); sweep(RINGS[pod['org']], [(-.015, 1.688), (.015, 1.688), (.015, 1.7), (-.015, 1.7)], hoop, loop=True)
    for i in range(n):
        a = pod['turn'] + (i + .5) * 360 / n; p = polar(c, .56, a); cylinder(STEEL, .009, .98, p, .74, 8, 0)
        felt = {'hq-a': MOSSFELT, 'hq-b': CORALFELT, 'agents': INKFELT, 'bots': CORALFELT}[pod['id']]; q = polar(c, .78, a); box(felt, (.92, .34, .03), (q[0], .74 + .19, q[1]), -rad(a), .012)
    for i, seat in enumerate(seats):
        a = pod['turn'] + i * 360 / n; yaw = SEATS[seat]['face']; out = yaw + math.pi; at = lambda r, d=0: (lambda p, t: (p[0] - math.sin(rad(a)) * d, p[1] + math.cos(rad(a)) * d))(polar(c, r, a), 0)
        p = at(.6); put('stand', *p, .74, out); q = at(.63); screen(seat, (q[0], 1.12, q[1]), out, .62, .35, 0)
        put('keyboard', *at(1.06), .742, yaw + math.pi); put('mouse', *at(1.06, -.27), .742); put(f'mug {i % 3}', *at(.88, .36), .742, R.random() * 6)
        p = SEATS[seat]; put(CHAIR[pod['id']], p['x'], p['z'], .016, yaw + R.uniform(-.06, .06))
        [lambda: put('small plant', *at(.86, -.4), .742, R.random() * 6), lambda: put('notepads', *at(.86, .34), .742, out + .3, .7), lambda: put('lamp', *at(.72, -.42), .742, out + .8), lambda: put('vase 1', *at(.8, -.4), .742, 0, .5)][i % 4]()
        if i % 2: b = at(1., .36); [box(m_, (.15, .022, .21), (b[0], .753 + k * .023, b[1]), out + .2 * k, .003) for k, m_ in enumerate((CORALFELT, SAND, MOSSFELT))]

# ---------------------------------------------------------------- huddle
c, r = drum('war', 'war'); room_floor(OAK, c, r - .03); rug(SAND, c, 2.2)
lathe(WALNUT, [(0, .705), (1.05, .705), (1.12, .725), (1.12, .738), (1.1, .745), (0, .745)], c, 0, 80); lathe(BRASS, [(.42, .016), (.42, .03), (.1, .1), (.08, .5), (.24, .705)], c, 0, 40)
for i in range(6): s = SEATS[f'war{i}']; put('chair leather' if i % 2 else 'chair moss', s['x'], s['z'], .016, s['face'])
for i in range(5): p = polar(c, .8, i * 72 + 12); put(f'mug {i % 3}', *p, .747, i)
put('laptop', *polar(c, .68, 240), .747, SEATS['war0']['face'] + math.pi); put('bowl', c[0] + .1, c[1], .747); put('notepads', *polar(c, .75, 90), .747, .4)
wall = arc(c, 2.72, 190, 270, 5); sweep(BLACK, [(0, .82), (.05, .82), (.05, 1.98), (0, 1.98)], wall)
bm = bmesh.new(); face = arc(c, 2.715, 191, 269, 5); grid(bm, [[(p[0], .85, p[1]), (p[0], 1.95, p[1])] for p, _, _ in face], [1 - i / (len(face) - 1) for i in range(len(face))], [0, 1]); bm.normal_update(); CURVED = bm
lathe(HALO, [(1., 2.42), (1., 2.45), (.95, 2.45), (.95, 2.42), (1., 2.42)], c, 0, 64); lathe(BRASS, [(1.02, 2.45), (1.02, 2.47), (.93, 2.47), (.93, 2.45), (1.02, 2.45)], c, 0, 64)
for a in (200, 260, 230): p, q = polar(c, .975, a), polar(c, r, a); tube(BRASS, [(p[0], 2.46, p[1]), (q[0], 2.2, q[1])], .008, 6)

# ---------------------------------------------------------------- library
c, r = drum('exec', 'exec'); room_floor(OAK, c, r - .03); rug(SAGE, (26.5, 6.4), 1.95)
A0, A1 = 202, 338; COLS = 11
for y in (.02, .42, .82, 1.2, 1.56, 1.9): sweep(WALNUT, [(-.17, y), (.17, y), (.17, y + .025), (-.17, y + .025)], arc(c, 2.42, A0, A1, 4))
for i in range(COLS + 1): a = A0 + (A1 - A0) * i / COLS; p = polar(c, 2.42, a); box(WALNUT, (.34, 1.9, .025), (p[0], .97, p[1]), -rad(a), .002)
sweep(PLASTER, [(.17, .02), (.18, .02), (.18, 1.92), (.17, 1.92)], arc(c, 2.42, A0, A1, 4))
BOOKS = [mat(f'Book {i}', h, .8) for i, h in enumerate(('#b5503a', '#e2d6bf', '#4c6049', '#29344a', '#d7a34a', '#8b9aa6', '#6d3a3a'))]
for i in range(COLS):
    for level, y in enumerate((.045, .445, .845, 1.225, 1.585)):
        a0 = A0 + (A1 - A0) * (i + .06) / COLS; a1 = A0 + (A1 - A0) * (i + .94) / COLS; a = a0; stop = a0 + (a1 - a0) * R.choice((.55, .8, 1, 1)); roomy = (.35, .35, .32, .3, .28)[level]
        if (i * 5 + level) % 13 == 4: p = polar(c, 2.38, (a0 + a1) / 2); put(R.choice(('vase 0', 'vase 1', 'small plant')), *p, y, i, .8); continue
        while a < stop:
            w = R.uniform(.018, .042); h = roomy * R.uniform(.66, .97); p = polar(c, 2.36 + R.uniform(-.015, .02), a); box(R.choice(BOOKS), (R.uniform(.16, .21), h, w), (p[0], y + h / 2, p[1]), -rad(a), 0, roll=0); a += math.degrees((w + .003) / 2.36)
for i in range(3): s = SEATS[f'lib{i + 1}']; put('lounge chair', s['x'], s['z'], .016, s['face'])
lathe(MARBLE, [(0, .36), (.43, .36), (.45, .37), (.45, .39), (0, .39)], (26.5, 6.4), 0, 40); lathe(WALNUT, [(.25, .016), (.25, .04), (.12, .2), (.2, .36)], (26.5, 6.4), 0, 28); put('vase 0', 26.4, 6.3, .39); put('notepads', 26.72, 6.52, .39, 1)
tube(BRASS, [(24.75, .03, 7.0), (24.75, 1.5, 7.0), (24.9, 1.85, 6.95), (25.3, 2.0, 6.85), (25.65, 1.92, 6.75)], .012, 8); cylinder(MARBLE, .17, .05, (24.75, 7.), .016, 24); lathe(BRASS, [(.03, 1.92), (.15, 1.78), (.155, 1.76)], (25.68, 6.74), 0, 24); lathe(WARM, [(0, 1.8), (.06, 1.79), (.075, 1.75), (0, 1.7)], (25.68, 6.74), 0, 18)

# ---------------------------------------------------------------- photo studio
c, r = ROOM['studio']['c'], 2.6; room_floor(CORK, c, r - .02)
for i, (a0, a1) in enumerate(((165, 285),)):
    sect = [(-.75, .012)] + [(-.6 + .6 * math.sin(t * math.pi / 16), .612 - .6 * math.cos(t * math.pi / 16)) for t in range(9)] + [(0, 2.35)]
    sweep(mat('Cyclorama', '#f6f3ee', .9), sect, arc(c, r - .04, a0, a1, 4), solid=False); sweep(PLASTER, [(0, 0), (.05, 0), (.05, 2.37), (0, 2.37)], arc(c, r - .035, a0, a1, 4))
t = (15.4, 17.3); lathe(PLASTER, [(.7, 0), (.7, .3), (.68, .32), (0, .32)], t, .01, 64); lathe(WARM, [(.71, .02), (.71, .035), (.7, .035), (.7, .02), (.71, .02)], t, 0, 64)
def softbox(x, z, y, yaw):
    for a in (0, 120, 240): p = polar((x, z), .34, a); tube(BLACK, [(x, .55, z), (p[0], .02, p[1])], .01, 6)
    tube(BLACK, [(x, .5, z), (x, y, z)], .012, 6); box(BLACK, (.74, .74, .16), (x, y + .1, z), yaw, .03, tilt=.35); f = Vector((x, y + .1, z)) + Matrix.Rotation(yaw, 4, 'Y') @ Matrix.Rotation(.35, 4, 'X') @ Vector((0, 0, .083)); box(WARM, (.68, .68, .008), tuple(f), yaw, 0, tilt=.35)
softbox(17.75, 16.55, 1.75, math.atan2(t[0] - 17.75, t[1] - 16.55)); softbox(14.6, 19.95, 1.75, math.atan2(t[0] - 14.6, t[1] - 19.95))
cam = (16.75, 18.65); yaw = math.atan2(t[0] - cam[0], t[1] - cam[1])
for a in (30, 150, 270): p = polar(cam, .38, a); tube(BLACK, [(cam[0], 1.15, cam[1]), (p[0], .02, p[1])], .013, 6)
put('camera', *cam, 1.17, yaw + math.pi, 1.1); put('boombox', 18.05, 19.3, .012, -2.2)

# ---------------------------------------------------------------- engine room
c, r = drum('server', 'server', edge=GRAPHITE); room_floor(RESIN, c, r - .03, rim=STEEL)
for i in range(9):
    a = 166 + i * 23.2
    if i == 8: continue
    p = polar(c, 2.02, a); yaw = facing(c, 1, a); box(BLACK, (.76, 1.95, .7), (p[0], .985, p[1]), yaw, .012); q = polar(c, 1.665, a); f = lambda dx, dy: (*yawed(q, yaw, dx, 0),)
    M = lambda x, y: (yawed(q, yaw, x, .001)[0], y, yawed(q, yaw, x, .001)[1]); SCREENS.append((f'rack{i}', [M(-.33, .12), M(.33, .12), M(.33, 1.86), M(-.33, 1.86)]))
sweep(COOL, [(-.36, 1.98), (-.33, 1.98), (-.33, 2.0), (-.36, 2.0)], arc(c, 2.02, 158, 338, 4)); sweep(GRAPHITE, [(-.4, 2.0), (.32, 2.0), (.32, 2.06), (-.4, 2.06)], arc(c, 2.02, 156, 340, 4))
p = (22.02, 5.6); box(GRAPHITE, (.5, 1.6, 1.15), (p[0] + .08, .8, p[1]), bevel=.03)  # the backup vault
def wheel(m, r0, r1, x, depth):
    bm = bmesh.new(); rows = [[(x - d, 1. + rr * math.sin(rad(a)), 5.6 + rr * math.cos(rad(a))) for rr, d in ((r1, 0), (r1, depth), (r0, depth), (r0, 0))] for a in range(0, 360, 10)]; grid(bm, rows, [i * .05 for i in range(37)], [0, .1, .2, .3, .4], True, True); Batch.of(m).add(finish(bm))
wheel(BRASS, .36, .42, 21.86, .05); wheel(CHROME, .001, .36, 21.86, .03); wheel(BRASS, .13, .155, 21.83, .05)
for a in range(0, 180, 60): tube(BRASS, [(21.79, 1 + .2 * math.sin(rad(a)), 5.6 + .2 * math.cos(rad(a))), (21.79, 1 - .2 * math.sin(rad(a)), 5.6 - .2 * math.cos(rad(a)))], .012, 8)
c2 = (20, 5.35); lathe(GRAPHITE, [(.3, 0), (.3, .02), (.1, .06), (.09, .68), (.2, .7)], c2, 0, 28); box(ASH, (1.05, .035, .55), (20, .725, 5.42), bevel=.012); put('stand', 20, 5.32, .74); screen('ollama', (20, 1.1, 5.31), 0, .72, .38); put('keyboard', 20, 5.6, .745); put('mug 2', 20.4, 5.5, .745); s = SEATS['ollama']; put('chair moss', s['x'], s['z'], 0, s['face'])
for i in range(3): tube(CORALFELT if i == 1 else BLACK, [(19.2 + i * .1, 1.9, 3.75), (19.3 + i * .1, 2.25, 3.9), (20 + i * .06, 2.35, 3.95), (20.7 - i * .1, 2.25, 3.9), (20.8 - i * .1, 1.9, 3.75)], .02, 6)

# ---------------------------------------------------------------- coffee bar
c, r = ROOM['break']['c'], ROOM['break']['r']; room_floor(mat('Bar tile', '#cfd8c9', .3, tex='terrazzo_tiles', tile=1.2, gray=.6, bump=.2), c, r - .02)
fr = arc(c, 2.2, 198, 312, 3); sweep(ASH, [(-.32, .08), (.34, .08), (.34, .9), (-.32, .9)], fr); fluted(CERAMIC3, c, 1.88, 198, 312, .1, .88, .06); sweep(MARBLE, [(-.42, .9), (.4, .9), (.4, .935), (.38, .945), (-.4, .945), (-.42, .935)], arc(c, 2.2, 196.5, 313.5, 3)); sweep(BLACK, [(-.28, 0), (.3, 0), (.3, .08), (-.28, .08)], fr); sweep(WARM, [(-.4, .87), (-.38, .87), (-.38, .885), (-.4, .885)], fr)
def on_bar(a, rr=2.25): p = polar(c, rr, a); return p, facing(c, rr, a)
p, y = on_bar(262); box(CHROME, (.72, .36, .42), (p[0], 1.16, p[1]), y, .03); box(CORALFELT, (.74, .05, .44), (p[0], 1.365, p[1]), y, .015); box(BLACK, (.7, .03, .4), (p[0], .965, p[1]), y, .006)
for d in (-.2, .2): q = yawed(p, y, d, .24); cylinder(CHROME, .035, .06, q, 1.1, 14); tube(BLACK, [(q[0], 1.13, q[1]), (*yawed(p, y, d, .4)[:1], 1.12, yawed(p, y, d, .4)[1])], .012, 8); put('mug 0', *q, .985, d * 9, .8)
for i in range(6): q = yawed(p, y, -.27 + i * .11, -.02); put(f'mug {i % 3}', *q, 1.39, i, .8)
p, y = on_bar(284); lathe(BLACK, [(0, 0), (.09, 0), (.09, .16), (.07, .22), (.09, .42), (.1, .44), (0, .44)], p, .945, 18); p, y = on_bar(238, 2.15); put('bowl', *p, .945); [put('croissant', p[0] + dx, p[1] + dz, .985 + dy, dx * 40) for dx, dz, dy in ((-.05, 0, 0), (.06, .03, 0), (0, -.05, .03))]
p, _ = on_bar(216); put('vase 0', *p, .945); leaves(LEAF2, 70, (.16, .2, .16), .1, 'bar', (p[0], 1.45, p[1])); [tube(BARK, [(p[0], 1.2, p[1]), (p[0] + dx, 1.6, p[1] + dz)], .005, 5) for dx, dz in ((.1, .05), (-.1, .08), (.02, -.12))]
t = (23.1, 18.5); lathe(ASH, [(0, .7), (.6, .7), (.64, .715), (.64, .73), (.62, .74), (0, .74)], t, 0, 56); lathe(STEEL, [(.34, 0), (.34, .015), (.06, .06), (.05, .6), (.2, .7)], t, 0, 32); put('mug 1', 22.8, 18.4, .742); put('mug 0', 23.3, 18.75, .742, 2); put('small plant', 23.12, 18.45, .742)
for i in range(4): s = SEATS[f'brk{i + 1}']; put('chair coral' if i % 2 else 'chair ink', s['x'], s['z'], .006, s['face'])

# ---------------------------------------------------------------- front desk and the sneaker wall
c = (29.5, 12.4); room_floor(mat('Lobby floor', '#d8c3a8', .4, tex='terrazzo_tiles', tile=1.6, gray=.4, bump=.2), (29.6, 12.2), 2.46)
fr = arc(c, 1.3, -72, 72, 3); sweep(ASH, [(-.3, .03), (.3, .03), (.3, .98), (.02, .98), (.02, .72), (-.3, .72)], fr); fluted(ASH, c, 1.61, -72, 72, .1, .97, .05); sweep(MARBLE, [(.0, .98), (.37, .98), (.37, 1.01), (.35, 1.02), (0, 1.02)], arc(c, 1.3, -74, 74, 3)); sweep(JARVIS, [(.33, .06), (.35, .06), (.35, .08), (.33, .08)], fr)
p = polar(c, 1.08, 20); screen('jarvis', (p[0], .98, p[1]), facing(c, 1, 20), .5, .3, -.35); put('floor plant', *polar(c, 1.42, -58), 1.02, 1, .42); put('mug 0', *polar(c, 1.1, -20), .72); put('football', *polar(c, 1.45, 60), 1.02, 0, .55)
A0, A1 = 127, 233; sweep(PLASTER, [(0, 0), (.09, 0), (.09, 2.62), (0, 2.62)], arc(c, 2.2, A0, A1, 3))
sweep(CORALFELT, [(-.012, .3), (0, .3), (0, 2.5), (-.012, 2.5)], arc(c, 2.2, A0 + 1, A1 - 1, 3))
k = 0
for level, y in enumerate((.42, .88, 1.34, 1.8, 2.24)):
    sweep(ASH, [(-.26, y), (-.01, y), (-.01, y + .024), (-.26, y + .024)], arc(c, 2.2, A0 + 2, A1 - 2, 3)); sweep(WARM, [(-.03, y - .012), (-.015, y - .012), (-.015, y - .001), (-.03, y - .001)], arc(c, 2.2, A0 + 2.5, A1 - 2.5, 3))
    for i in range(9): a = A0 + 8 + i * 11.3; put(SHOES[(k * 5 + level * 3) % len(SHOES)], *polar(c, 2.06, a), y + .024, rad(-a) + (math.pi if level % 2 else 0) + .3); k += 1

# ---------------------------------------------------------------- race control
c, r = drum('ops', 'ops', 1.7, .8); room_floor(mat('Control floor', '#7f8a86', .5, tex='poly_wool_herringbone', tile=.9, gray=.9), c, r - .03, rim=STEEL); g = (28.4, 17.5)
sweep(ASH, [(-.3, .7), (.3, .7), (.3, .735), (-.3, .735)], arc(g, .92, 178, 272, 5)); sweep(BLACK, [(.2, 0), (.24, 0), (.24, .7), (.2, .7)], arc(g, .92, 180, 270, 6))
for i, a in enumerate((196, 225, 254)): p = polar(g, 1.05, a); put('stand', *p, .735, facing(g, 1, a)); screen('guard' if i == 1 else f'guard{i}', (p[0], 1.1, p[1]), facing(g, 1, a), .5, .3)
put('keyboard', *polar(g, .74, 225), .737, facing(g, 1, 225)); put('mug 1', *polar(g, .8, 262), .737); s = SEATS['guard']; put('chair ink', s['x'], s['z'], .006, s['face'])
s = SEATS['ship']; f = s['face']; p = (s['x'] + math.sin(f) * .55, s['z'] + math.cos(f) * .55); box(STEEL, (.1, .95, .1), (p[0], .475, p[1]), f, .01); box(STEEL, (.44, .02, .34), (p[0], .01, p[1]), f, .006); box(GRAPHITE, (.56, .05, .38), (p[0], 1., p[1]), f, .015, tilt=-.4); q = yawed(p, f, -.0, -.0); cylinder(RED, .07, .07, q, 1.02, 24, .012); screen('ship', (*yawed(p, f, .0, .19)[:1], 1.12, yawed(p, f, 0, .19)[1]), f + math.pi, .4, .16, -.3)

# ---------------------------------------------------------------- the courtyard
c = (18.6, 11.6); room_floor(GRAVEL, c, 2.9, rim=STEEL)
for i in range(26):
    a = i * 137.5; rr = 1.75 + 1.05 * ((i * .618) % 1); disc(MOSS, polar(c, rr, a), .1 + .16 * ((i * .37) % 1), .009 + i * .0002, segs=14)
for i in range(20): a0 = i * 18 + .8; sweep(ASH, [(-.26, .42), (.26, .42), (.27, .43), (.27, .45), (.26, .46), (-.26, .46)], arc(c, 1.24, a0, a0 + 16.6, 4))
lathe(CONCRETE, [(1.4, 0), (1.4, .38), (1.36, .42), (.96, .42), (.96, .52), (.92, .54), (.88, .52), (.88, .46), (0, .46)], c, 0, 72); lathe(WARM, [(1.42, .04), (1.42, .055), (1.405, .055), (1.405, .04), (1.42, .04)], c, 0, 72)
lathe(MOSS, [(.88, .46), (.75, .53), (.5, .6), (.25, .64), (0, .65)], c, 0, 32); put('moss rock 1', c[0] + .45, c[1] + .35, .5, 1, .16); put('fern', c[0] - .45, c[1] + .4, .5, 2, .55); put('fern', c[0] + .2, c[1] - .55, .5, 4, .5)
tips = []
def limb(p, d, length, width, depth, r):
    pts = [p]; q = Vector(p); v = Vector(d)
    for _ in range(4): v = (v + Vector((r.gauss(0, .13), r.gauss(.03, .07), r.gauss(0, .13)))).normalized(); q = q + v * length / 4; pts.append(tuple(q))
    tube(BARK, pts, width, 7 if depth < 2 else 5, taper=.62)
    if depth == 3: tips.append(tuple(q)); return
    for i in range(3 if depth else 3): a = r.random() * 6.283; s = .75 if depth else .62; limb(tuple(q), (v + Vector((math.cos(a) * s, r.uniform(-.05, .3), math.sin(a) * s))).normalized(), length * r.uniform(.6, .78), width * .58, depth + 1, r)
tr = random.Random(11)
for a in (20, 140, 262): p = polar(c, .12, a); limb((p[0], .55, p[1]), Vector((math.cos(rad(a)) * .34, 1, math.sin(rad(a)) * .34)).normalized(), 1.25, .055, 0, tr)
for i, p in enumerate(tips): leaves(LEAF if i % 3 else LEAF2, 42, (.42, .26, .42), .125, i, p, .9, .3)

for o in PLAN['OBSTACLES']:
    if o['id'] == 'planter':
        c = o['c']; lathe(R.choice((CERAMIC, CERAMIC3)), [(.26, 0), (.38, .5), (.36, .52), (.34, .5), (.33, .46), (0, .46)], c, 0, 36); cylinder(SOIL, .33, .02, c, .45, 24, 0); leaves(LEAF, 60, (.27, .1, .27), .2, str(c), (c[0], .56, c[1])); put('pachira', *c, .4, R.random() * 6, .85)

# ---------------------------------------------------------------- pool, island and landscape
def shore(a): return 17.6 + 1.5 * math.sin(3 * a + 1) + .9 * math.sin(5 * a + 2.2) + .5 * math.sin(9 * a)
def outside(x, z):  # distance from the building line, and bearing
    nx = max(12, min(24, x)); return math.hypot(x - nx, z - 12), math.atan2(z - 12, x - 18)
def wave(x, z): return math.sin(x * .13 + 1.3) * math.cos(z * .11 - .4) + .5 * math.sin(x * .31 + z * .23) + .25 * math.sin(x * .7 - z * .6)
def height(x, z):
    d, a = outside(x, z); e = d - shore(a)
    if e < 0: return -.38 + max(-1.1, e * .45)
    back = max(0, min(1, .5 - ((x - 18) * .6 + (z - 12) * .8) / 90)); hill = (e / 45) ** 1.35 * (2.5 + 11 * back ** 2.2)
    path = math.exp(-((z - 12.5) / 1.6) ** 2) if x > 36 else 0
    return -.38 + min(.34, e * .32) + (hill + .32 * wave(x, z) * min(1, e / 5)) * (1 - path) + .06 * path
bm = bmesh.new(); rows = []; RAD = [11.9, 13, 14.5, 15.3] + [15.6 + i * .35 for i in range(16)] + [21.5 * 1.047 ** i for i in range(36)]
for rr in RAD: rows.append([(p[0], height(*p), p[1]) for p, _, _ in stadium(rr, *CENTRES, step=2., run=.6)])
grid(bm, rows, RAD, list(range(len(rows[0]) + 1)), closed_v=True); lay = bm.loops.layers.uv.active
for f in bm.faces:
    for l in f.loops: l[lay].uv = (l.vert.co.x, l.vert.co.z)
up(bm); Batch.of(GROUND, 'terrain').add(bm)
band(WATER, stadium(21.5, *CENTRES), stadium(OUTER - .3, *CENTRES), -.4, 'water')
# bridge of ash boards, then a gravel path
for i in range(30): x = 36.08 + i * .2; box(ASH, (.18, .05, 2.), (x, -.025, 12.5), bevel=.006)
for z in (11.6, 13.4): box(GRAPHITE, (6., .14, .08), (39, -.12, z), bevel=.01); box(WARM, (5.9, .012, .02), (39, -.2, z + (.05 if z > 12 else -.05)), bevel=0)
pad = (PLAN['PAD']['x'], PLAN['PAD']['z']); lathe(CONCRETE, [(1.5, -.9), (1.55, -.1), (1.5, -.04), (1.1, -.04), (1.1, 0), (0, 0)], pad, 0, 56); lathe(WARM, [(1.3, -.038), (1.3, -.025), (1.26, -.025), (1.26, -.038), (1.3, -.038)], pad, 0, 56); disc(LINE, pad, .82, .004, 'static', 40, .74); disc(CORALFELT, pad, .5, .004, 'static', 40)
for x, z in ((32.6, 19.9), (32.0, 18.9), (31.3, 18.0)): pass
L = random.Random(5)
def ashore(e0, e1, a=None):
    a = L.random() * 2 * math.pi if a is None else a
    for _ in range(60):
        x, z = 18 + math.cos(a) * L.uniform(10, 90), 12 + math.sin(a) * L.uniform(10, 90); d, b = outside(x, z); e = d - shore(b)
        if e0 < e < e1: return x, z, e
        a = L.random() * 2 * math.pi
    return None
taken = []
def clear(x, z, gap): return all((x - q[0]) ** 2 + (z - q[1]) ** 2 > (gap + q[2]) ** 2 for q in taken) and not (x > 34 and abs(z - 12.5) < 2.2)
def front(x, z): return ((x - 18) * .6 + (z - 12) * .8)
pines = 0
for _ in range(5200):
    q = ashore(2.2, 62); 
    if not q: continue
    x, z, e = q; f = front(x, z)
    if f > 17 and (e < 5 or L.random() < .55): continue
    if L.random() < .25 and wave(x * .8, z * .8) < 0: continue
    if pines < 430 and clear(x, z, 1.05): put(f'pine {L.randrange(3)}', x, z, height(x, z) - .05, L.random() * 6.3, L.uniform(.6, 1.08) * (.62 if f > 12 else 1)); taken.append((x, z, 1.)); pines += 1
for _ in range(500):
    q = ashore(-.8, 2.6)
    if q and clear(q[0], q[1], .5) and len(taken) < pines + 34: n = L.choice(('boulder 0', 'boulder 1', 'moss rock 0', 'moss rock 1')); k = L.uniform(.35, .9); put(n, q[0], q[1], height(q[0], q[1]) - .12 * k, L.random() * 6.3, k); taken.append((q[0], q[1], k * .9))
for n, count, e0, e1, k0, k1 in (('fern', 170, .15, 9, .7, 1.5), ('shrub', 46, .8, 14, .35, .8)):
    done = 0
    for _ in range(1500):
        q = ashore(e0, e1)
        if done < count and q and clear(q[0], q[1], .15): put(n, q[0], q[1], height(q[0], q[1]) - .04, L.random() * 6.3, L.uniform(k0, k1)); done += 1
bm = bmesh.new()  # reeds and tall grass on the bank, tufts further out
for i in range(11000):
    q = ashore(-.7, 1.6) if i < 5000 else ashore(1, 16)
    if q and i >= 5000 and wave(q[0] * 2.3, q[1] * 2.3) < .25: continue
    if not q or not clear(q[0], q[1], -.1): continue
    x, z, e = q; h = L.uniform(.25, .75) * (1.2 if e < .3 else .7); y = height(x, z); a = L.random() * 6.3; dx, dz = math.cos(a) * .014, math.sin(a) * .014; bx, bz = L.gauss(0, .16) * h, L.gauss(0, .16) * h
    v = [bm.verts.new(p) for p in ((x - dx, y, z - dz), (x + dx, y, z + dz), (x + dx * .7 + bx * .4, y + h * .6, z + dz * .7 + bz * .4), (x - dx * .7 + bx * .4, y + h * .6, z - dz * .7 + bz * .4), (x + bx, y + h, z + bz))]
    bm.faces.new(v[:4]); bm.faces.new((v[3], v[2], v[4]))
bm.normal_update(); Batch.of(mat('Reeds', '#a3a663', .9), 'plants').add(bm)

# ---------------------------------------------------------------- turn it all into objects
SOLID = {}
for (m, layer), b in Batch.all.items():
    if not b.f: continue
    ob = mesh_object(f'{layer} {m}', b.v, b.f, scaled(b, m), MATS[m]); ob['layer'] = layer; SOLID[(m, layer)] = ob
for name, q in SCREENS:
    m = mat('Screen', '#0a0c10', .25) if 'Screen' not in MATS else 'Screen'; ob = mesh_object('Screen_' + name, q, [[0, 1, 2, 3]], [(0, 0), (1, 0), (1, 1), (0, 1)], MATS['Screen']); ob['layer'] = 'screen'
b = Batch('Screen', 'screen'); b.add(CURVED, None); ob = mesh_object('Screen_briefing', b.v, b.f, b.uv, MATS['Screen']); ob['layer'] = 'screen'
def instance(name, x, y, z, yaw, s, label=None):
    k = KINDS[name]; ob = bpy.data.objects.new(label or f'i {name}', k.data); C.scene.collection.objects.link(ob); ob.location = (x, -z, y); ob.rotation_euler = (0, 0, yaw); ob.scale = (s, s, s); ob['layer'] = 'props'; return ob
for p in PLACED: instance(*p)
instance(SHOES[0], 15.4, .33, 17.3, .6, 3.4, 'Turntable')
for k in KINDS.values(): bpy.data.objects.remove(k)
tri = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)
g = SOLID[(GROUND, 'terrain')].data; col = g.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
tones = [np.array(lin(h)[:3]) for h in ('#f4fff0', '#dcc59c', '#86a596', '#c79a88')]
for i, v in enumerate(g.vertices):
    x, z = v.co.x, -v.co.y; a, b2, d2 = wave(x * 1.7, z * 1.7) * .5 + .5, wave(z * 2.6 + 9, x * 2.2) * .5 + .3, wave(x * 3.1 + 4, z * 3.3)
    t = tones[0] * (.8 + .2 * a); t = t + (tones[1] - t) * max(0, min(.75, b2)); t = t + (tones[2] - t) * max(0, min(.7, -b2 + .2)); t = t + (tones[3] - t) * max(0, min(.55, d2 - .75)); wet = max(0, min(1, (v.co.z + .42) / .25)); col.data[i].color = (*(t * (.35 + .65 * wet)), 1)
n = MATS[GROUND].node_tree; b3 = n.nodes['Principled BSDF']; old = b3.inputs['Base Color'].links[0].from_socket; mx = n.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1; va = n.nodes.new('ShaderNodeVertexColor'); va.layer_name = 'Col'; n.links.new(old, mx.inputs[6]); n.links.new(va.outputs[0], mx.inputs[7]); n.links.new(mx.outputs[2], b3.inputs['Base Color'])
total = {}
kinds = {}
for o in bpy.data.objects:
    total[o.get('layer')] = total.get(o.get('layer'), 0) + tri(o)
    if o['layer'] == 'props': kinds[o.data.name] = kinds.get(o.data.name, 0) + tri(o)
print('HEAVY', sorted(((n, k) for k, n in kinds.items()), reverse=True)[:12])
print('TRIANGLES', total, 'objects', len(bpy.data.objects), 'pines', pines)
bpy.ops.file.make_paths_absolute(); bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=True)
