"""APEX 4.11 - stone lion, dark altar and the Obelisk for public/models/props.bin, made with Blender (pip install bpy==5.3.1).
  python dev/build-relics.py <folder with the downloaded files> <props.bin>
The files are CC0 models from Sketchfab (docs/ASSETS_DE.md names them) and a CC0 rock texture from Poly Haven. Each model is
made small, its picture becomes the colour of its corners, and the piece is appended to props.bin (an older one of the same
name is replaced). Run it again after dev/build-props.mjs."""
import bpy, bmesh, sys, json, struct, math, os, random
import numpy as np
from mathutils import Vector, noise
src, out = [a for a in sys.argv[1:] if not a.startswith('-')][-2:]
STONE, WOOD, PLAIN = 170, 85, 0

def clean(): bpy.ops.wm.read_factory_settings(use_empty=True)
def load(f):
    clean(); bpy.ops.import_scene.gltf(filepath=os.path.join(src, f)); ms = [o for o in bpy.data.objects if o.type == 'MESH']
    for o in bpy.data.objects: o.select_set(o in ms)
    bpy.context.view_layer.objects.active = ms[0]
    if len(ms) > 1: bpy.ops.object.join()
    o = ms[0]; bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); bm.to_mesh(o.data); bm.free(); return o
def texture(o):
    m = o.data.materials[0]; t = next(l.from_node.image for l in m.node_tree.links if l.to_socket.name == 'Base Color' and l.from_node.type == 'TEX_IMAGE')
    return picture(t)
def picture(img, n=160):
    w, h = img.size; a = np.empty(w * h * 4, dtype=np.float32); img.pixels.foreach_get(a); a = a.reshape(h, w, 4)[:, :, :3]; s = max(1, w // n); a = a[:h // s * s, :w // s * s].reshape(h // s, s, w // s, s, 3).mean((1, 3)); return a
def thin(o, tris):
    n = sum(len(p.vertices) - 2 for p in o.data.polygons); d = o.modifiers.new('d', 'DECIMATE'); d.ratio = min(1, tris / n); d.use_collapse_triangulate = True; bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='d')
def shade(o, deg=48): o.data.shade_smooth(); o.data.set_sharp_from_angle(angle=math.radians(deg))
def piece(o, colour):
    """colour(corner's point, uv) -> r, g, b (0-1, as it looks) and substance"""
    me = o.data; me.calc_loop_triangles(); uv = me.uv_layers.active; cn = me.corner_normals; P, N, C, I, seen, first = [], [], [], [], {}, {}
    for t in me.loop_triangles:
        for l in t.loops:
            v = me.loops[l].vertex_index; p = me.vertices[v].co; n = cn[l].vector
            if v not in first: first[v] = colour(p, uv.data[l].uv if uv else None)
            c = first[v]; k = (v, round(n.x * 8), round(n.y * 8), round(n.z * 8))
            if k not in seen: seen[k] = len(P); P.append((p.x, p.z, -p.y)); N.append((n.x, n.z, -n.y)); C.append([int(max(0, min(1, x)) * 255) for x in c[:3]] + [c[3]])
            I.append(seen[k])
    P = np.array(P); lo, hi = P.min(0), P.max(0); mid = np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]); k = (hi - lo).max() / 32000
    return dict(n=len(P), t=len(I), k=round(k, 9), s=[round(float(x), 2) for x in hi - lo], p=np.round((P - mid) / k).astype('<i2'), q=np.round(np.array(N) * 127).astype('i1'), c=np.array(C, dtype='u1'), i=np.array(I))
at = lambda t, uv: t[int((uv[1] % 1) * t.shape[0]) % t.shape[0], int((uv[0] % 1) * t.shape[1]) % t.shape[1]]
grey = lambda c: float(c[0] * .3 + c[1] * .59 + c[2] * .11)
def stone(tint, lift=1.0, base=.2): # the colours of the picture become light and dark of one stone
    return lambda c: (*[x * (base + grey(c) * lift) for x in tint], STONE)
made = {}
def height(o, h):
    z = [v.co.z for v in o.data.vertices]; s = h / (max(z) - min(z))
    for v in o.data.vertices: v.co *= s

def simple(f, name, tris, h, paint, deg=48):
    o = load(f); t = texture(o)
    thin(o, tris); height(o, h); shade(o, deg); made[name] = piece(o, lambda p, uv: paint(at(t, uv)))
simple('62662d27.glb', 'statuelion', 2600, 1.5, stone((.8, .77, .7), .62, .52))
def altar(c):
    r, g, b = c; warm = r - b
    g0 = grey(c); k = 1.25; return tuple(.12 + k * (x * .6 + g0 * .4) for x in (r * .96, g, b * .96)) + (PLAIN if g0 > .5 else STONE,)
simple('7c28d490.glb', 'altarskulls', 3200, 1.45, altar)

def obelisk():
    clean(); random.seed(4); bm = bmesh.new()
    def block(w, d, z0, z1, top=1.0, bevel=.03, cuts=3, rough=.018, seed=0):
        r = bmesh.ops.create_cube(bm, size=1); vs = r['verts']
        for v in vs: k = top if v.co.z > 0 else 1; v.co = Vector((v.co.x * w * k, v.co.y * d * k, z0 if v.co.z < 0 else z1))
        es = list({e for v in vs for e in v.link_edges}); b = bmesh.ops.bevel(bm, geom=es, offset=bevel, segments=1, affect='EDGES'); fs = [f for f in bm.faces if f.index == -1 or f in b['faces'] or any(v in vs for v in f.verts)]
        return fs
    block(1.5, 1.5, 0, .2, .97, .035); block(1.2, 1.2, .2, .44, .95, .035); block(.98, .98, .44, .74, .84, .04)
    block(.66, .66, .74, 4.35, .66, .035); bm.normal_update()
    long = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 2]; bmesh.ops.subdivide_edges(bm, edges=long, cuts=17, use_grid_fill=True)
    wide = [e for e in bm.edges if e.calc_length() > .3 and max(v.co.z for v in e.verts) > .74 and abs(e.verts[0].co.z - e.verts[1].co.z) < .02]; bmesh.ops.subdivide_edges(bm, edges=wide, cuts=3, use_grid_fill=True)
    flat = [e for e in bm.edges if e.calc_length() > .3 and max(v.co.z for v in e.verts) <= .76]; bmesh.ops.subdivide_edges(bm, edges=flat, cuts=3, use_grid_fill=True)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    for v in bm.verts: # weather: small dents everywhere, bites out of the edges
        p = v.co; d = noise.noise_vector(p * 2.3) * .022; out_ = Vector((p.x, p.y, 0)); r = max(abs(p.x), abs(p.y)); corner = min(abs(p.x), abs(p.y)) / max(r, 1e-6); bite = max(0, noise.noise(p * 1.9 + Vector((7, 3, 1))) - .12) * max(0, corner - .55) * .42
        if p.z > .02: v.co = p + Vector((d.x, d.y, d.z * .5)) - out_ * bite
    me = bpy.data.meshes.new('o'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('o', me); bpy.context.collection.objects.link(o); shade(o, 24)
    rock = picture(bpy.data.images.load(os.path.join(src, 'rock.jpg')), 256)
    def col(p, uv):
        g = grey(at(rock, (p.x * .4 + p.y * .3 + .5, p.z * .22))); h = min(1, p.z / 4.35); k = .42 + .8 * g; moss = max(0, noise.noise(p * 2.1 + Vector((1, 9, 4))) + .25 - h * 1.5)
        dark = (.8, .75, .9) if p.z > .74 else (.92, .89, .87); c = [x * k for x in dark]; m = min(.7, moss * 1.5); return (c[0] * (1 - m) + .25 * m, c[1] * (1 - m) + .31 * m, c[2] * (1 - m) + .16 * m, STONE)
    made['obelisk'] = piece(o, col)
obelisk()

b = open(out, 'rb').read(); n = struct.unpack('<I', b[4:8])[0]; head = json.loads(b[8:8 + n]); body = b[8 + n:]; order = sorted((x for x in head['pieces'].items() if x[0] not in made), key=lambda x: x[1]['p']); cut = min([x['p'] for k, x in head['pieces'].items() if k in made] or [len(body)]); buf = bytearray(body[:cut]); head['pieces'] = dict(order)
def put(a):
    p = len(buf); buf.extend(a.tobytes()); buf.extend(bytes(-len(buf) % 4)); return p
for k, m in made.items():
    print(k, 'triangles', m['t'] // 3, 'corners', m['n'], 'size', m['s']); head['pieces'][k] = dict(n=m['n'], t=m['t'], k=m['k'], s=m['s'], p=put(m['p']), q=put(m['q']), c=put(m['c']), i=put(m['i'].astype('<u2')))
js = json.dumps(head, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); open(out, 'wb').write(b'APXP' + struct.pack('<I', len(js)) + js + bytes(buf)); print(len(b), '->', 8 + len(js) + len(buf))
