"""Small modelling kit. Everything is written in plan coordinates (metres: x right, y up, z to the
front, the same numbers as track-layout.mjs) and turned into Blender's axes when a mesh is made."""
import bpy, bmesh, math, random
import numpy as np
from mathutils import Vector, Matrix
C = bpy.context
rad = math.radians
def polar(c, r, a): return (c[0] + r * math.cos(rad(a)), c[1] + r * math.sin(rad(a)))
def facing(c, r, a): return math.atan2(-math.cos(rad(a)), -math.sin(rad(a)))  # yaw that looks back at c

class Batch:
    """Faces that share a material and a lightmap end up in one mesh, so one draw call."""
    all = {}
    def __init__(s, material, layer): s.material, s.layer, s.v, s.f, s.uv, s.smooth = material, layer, [], [], [], []
    @staticmethod
    def of(material, layer='static'):
        return Batch.all.setdefault((material, layer), Batch(material, layer))
    def add(s, bm, uv=None):
        base = len(s.v); bm.verts.index_update(); s.v += [v.co[:] for v in bm.verts]
        lay = bm.loops.layers.uv.active
        for f in bm.faces:
            s.f.append([base + v.index for v in f.verts])
            n = f.normal; axis = max(range(3), key=lambda i: abs(n[i]))
            for l in f.loops:
                if lay: s.uv.append(l[lay].uv[:]); continue
                p = l.vert.co; s.uv.append((p[2], p[1]) if axis == 0 else (p[0], p[2]) if axis == 1 else (p[0], p[1]))
        bm.free()

def mesh_object(name, v, f, uv, material, angle=38):
    me = bpy.data.meshes.new(name); me.from_pydata([(x, -z, y) for x, y, z in v], [], f)
    layer = me.uv_layers.new(name='UVMap'); layer.data.foreach_set('uv', np.array(uv, 'f').ravel())
    me.materials.append(material); me.validate(); me.shade_smooth()
    me.set_sharp_from_angle(angle=rad(angle))
    ob = bpy.data.objects.new(name, me); C.scene.collection.objects.link(ob); return ob

def finish(bm, recalc=True):
    if recalc: bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update(); return bm

def box(m, size, at, yaw=0., bevel=.006, layer='static', tilt=0., roll=0.):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel and min(size) > bevel * 2.5: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=2 if bevel > .012 else 1, affect='EDGES', profile=.5)
    # texture coordinates belong to the piece, not the room, so grain follows the part
    lay = bm.loops.layers.uv.new(); bm.normal_update(); shift = (hash((round(at[0], 2), round(at[2], 2))) % 97) / 97
    for f in bm.faces:
        ax = max(range(3), key=lambda i: abs(f.normal[i]))
        for l in f.loops: p = l.vert.co; l[lay].uv = ((p[2] + shift, p[1]) if ax == 0 else (p[0] + shift, p[2]) if ax == 1 else (p[0] + shift, p[1]))
    M = Matrix.Translation(at) @ Matrix.Rotation(yaw, 4, 'Y') @ Matrix.Rotation(tilt, 4, 'X') @ Matrix.Rotation(roll, 4, 'Z')
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts); Batch.of(m, layer).add(finish(bm, False))

def grid(bm, rows, us, vs, closed_u=False, closed_v=False):
    """Skin a rectangle of points. rows[i][j]: i runs along the path, j around the section."""
    lay = bm.loops.layers.uv.active or bm.loops.layers.uv.new()
    V = [[bm.verts.new(p) for p in r] for r in rows]; n, k = len(V), len(V[0])
    for i in range(n if closed_u else n - 1):
        for j in range(k if closed_v else k - 1):
            a, b = (i + 1) % n, (j + 1) % k
            f = bm.faces.new((V[i][j], V[a][j], V[a][b], V[i][b]))
            for l, uv in zip(f.loops, ((us[i], vs[j]), (us[i + 1], vs[j]), (us[i + 1], vs[j + 1]), (us[i], vs[j + 1]))): l[lay].uv = uv
    return V

def sweep(m, section, frames, layer='static', loop=False, solid=True, scale=None):
    """Drag a section [(out, up)…] along frames [((x, z), (nx, nz), lift)…]. solid: section is a closed outline."""
    bm = bmesh.new(); rows, us, d = [], [0], 0
    for i, (p, n, lift) in enumerate(frames):
        rows.append([(p[0] + n[0] * o, u + lift, p[1] + n[1] * o) for o, u in section])
    mid = lambda r: [sum(q[i] for q in r) / len(r) for i in range(3)]
    ring = rows + ([rows[0]] if loop else [])
    for a, b in zip(ring, ring[1:]): d += math.dist(mid(a), mid(b)); us.append(d)
    pts = section + ([section[0]] if solid else []); vs = [0]
    for a, b in zip(pts, pts[1:]): vs.append(vs[-1] + math.dist(a, b))
    V = grid(bm, rows, us, vs, loop, solid)
    if solid and not loop:
        for r in (V[0], V[-1]):
            f = bm.faces.new(r); lay = bm.loops.layers.uv.active
            for l, q in zip(f.loops, section): l[lay].uv = q
    Batch.of(m, layer).add(finish(bm, solid))  # an open skin faces inwards when its section runs upwards

def arc(c, r, a0, a1, step=3.):
    n = max(2, math.ceil(abs(a1 - a0) / step)); out = []
    for i in range(n + 1):
        a = a0 + (a1 - a0) * i / n; out.append((polar(c, r, a), (math.cos(rad(a)), math.sin(rad(a))), 0))
    return out
def ring(c, r, step=4.): return arc(c, r, 0, 360, step)[:-1]
def stadium(r, a=(12, 12), b=(24, 12), step=4., run=1.):
    out = arc(b, r, -90, 90, step)
    n = round((b[0] - a[0]) / run); out += [((b[0] - run * i, b[1] + r), (0, 1), 0) for i in range(1, n)]
    out += arc(a, r, 90, 270, step); out += [((a[0] + run * i, a[1] - r), (0, -1), 0) for i in range(1, n)]
    return out

def lathe(m, profile, c, y=0., segs=28, layer='static', solid=False):
    """Turn a profile [(radius, height)…] around a vertical axis."""
    bm = bmesh.new(); fr = ring((0, 0), 0, 360 / segs)
    rows = [[(c[0] + n[0] * r, y + h, c[1] + n[1] * r) for r, h in profile] for _, n, _ in fr]
    rmax = max(r for r, _ in profile); us = [2 * math.pi * rmax * i / segs for i in range(segs + 1)]; vs = [0]
    for a, b in zip(profile, profile[1:]): vs.append(vs[-1] + math.dist(a, b))
    grid(bm, rows, us, vs, True)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); Batch.of(m, layer).add(finish(bm))
def cylinder(m, r, h, c, y=0., segs=24, bevel=.006, layer='static'):
    b = min(bevel, r * .4, h * .4); lathe(m, [(0, 0), (r - b, 0), (r, b), (r, h - b), (r - b, h), (0, h)], c, y, segs, layer)

def disc(m, c, r, y, layer='floor', segs=72, inner=0., both=False):
    bm = bmesh.new()
    if inner:
        a = [bm.verts.new((*polar(c, r, 360 * i / segs),)[:1] + (y,) + (polar(c, r, 360 * i / segs)[1],)) for i in range(segs)]
        b = [bm.verts.new((polar(c, inner, 360 * i / segs)[0], y, polar(c, inner, 360 * i / segs)[1])) for i in range(segs)]
        for i in range(segs): bm.faces.new((a[i], b[i], b[(i + 1) % segs], a[(i + 1) % segs]))
    else: bm.faces.new([bm.verts.new((polar(c, r, -360 * i / segs)[0], y, polar(c, r, -360 * i / segs)[1])) for i in range(segs)])
    up(bm); Batch.of(m, layer).add(bm)
def up(bm):
    bm.normal_update()
    for f in bm.faces:
        if f.normal.y < 0: f.normal_flip()
    bm.normal_update()
def band(m, outer, inner, y, layer='floor', loop=True):
    """A flat ribbon between two frame lists of the same length."""
    bm = bmesh.new(); a = [bm.verts.new((p[0], y, p[1])) for p, _, _ in outer]; b = [bm.verts.new((p[0], y, p[1])) for p, _, _ in inner]
    n = len(a)
    for i in range(n if loop else n - 1): bm.faces.new((a[i], b[i], b[(i + 1) % n], a[(i + 1) % n]))
    up(bm); Batch.of(m, layer).add(bm)
def polygon(m, points, y, layer='floor'):
    bm = bmesh.new(); bm.faces.new([bm.verts.new((x, y, z)) for x, z in points]); bmesh.ops.triangulate(bm, faces=bm.faces[:]); up(bm); Batch.of(m, layer).add(bm)

def tube(m, points, r, segs=8, layer='static', closed=False, taper=1.):
    """A round bar through points (x, y, z)."""
    P = [Vector(p) for p in points]; n = len(P); rows = []; side = None; us = [0]
    for i, p in enumerate(P):
        t = (P[(i + 1) % n] - P[i - 1]) if closed else (P[min(i + 1, n - 1)] - P[max(i - 1, 0)]); t.normalize()
        side = (side - t * side.dot(t)) if side else t.cross(Vector((0, 1, 0)) if abs(t.y) < .9 else Vector((1, 0, 0))); side.normalize(); o = t.cross(side)
        k = r * (1 + (taper - 1) * i / max(1, n - 1)); rows.append([tuple(p + side * math.cos(2 * math.pi * j / segs) * k + o * math.sin(2 * math.pi * j / segs) * k) for j in range(segs)])
        if i: us.append(us[-1] + (P[i] - P[i - 1]).length)
    us.append(us[-1] + (P[0] - P[-1]).length)
    bm = bmesh.new(); V = grid(bm, rows, us, [2 * math.pi * r * j / segs for j in range(segs + 1)], closed, True)
    if not closed: bm.faces.new(V[0]); bm.faces.new(V[-1])
    Batch.of(m, layer).add(finish(bm))

def fluted(m, c, r, a0, a1, y0, y1, pitch=.055, depth=.016, layer='static'):
    """A curved front of half-round slats."""
    k = max(1, round(rad(abs(a1 - a0)) * r / pitch)); fr = []
    for i in range(k):
        for j in range(5):
            a = a0 + (a1 - a0) * (i + j / 5) / k; d = depth * math.sin(math.pi * j / 5); q = polar(c, r + d, a); fr.append((q, (0, 0), 0))
    q = polar(c, r, a1); fr.append((q, (0, 0), 0)); sweep(m, [(0, y1), (0, y0)], fr, layer, solid=False)
def quad(m, a, b, c, d, layer, uv=((0, 0), (1, 0), (1, 1), (0, 1))):
    bm = bmesh.new(); f = bm.faces.new([bm.verts.new(p) for p in (a, b, c, d)]); lay = bm.loops.layers.uv.new()
    for l, u in zip(f.loops, uv): l[lay].uv = u
    bm.normal_update(); Batch.of(m, layer).add(bm)
