"""Reticle dev kit, 260 x 180 mm. Units are decimetres, Z is up, the die centre is x=0, y=0.

blender -b -P art/kit.py -- [draft]
Writes art/kit.blend, public/models/kit-raw.glb and the baked light (.work/*.npy).
Light is baked because the visitor orbits the camera and never moves the kit."""
import bpy, math, os, random, sys
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, '..', '.work')
os.makedirs(WORK, exist_ok=True)
DRAFT = 'draft' in sys.argv
SIZE = 1024 if DRAFT else 2048
SPP = 24 if DRAFT else 192
R = random.Random(4)

bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
S.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == 'METAL'
S.cycles.device = 'GPU'


def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c)


def mat(name, color, rough, metal=0.):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*lin(color), 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    return m


M = {
    'anodised': mat('anodised', '#1d1e22', .42, .55), 'alu': mat('alu', '#c4c8ce', .28, 1.),
    'board': mat('board', '#0f1512', .38), 'gold': mat('gold', '#dba94a', .26, 1.),
    'ceramic': mat('ceramic', '#e9e4d8', .55), 'plastic': mat('plastic', '#111114', .5),
    'fibre': mat('fibre', '#f5b800', .36), 'white': mat('white', '#efefec', .45),
    'green': mat('green', '#1f8f5a', .42), 'silk': mat('silk', '#d9d9d2', .7),
    'glass': mat('glass', '#b9c4c4', .12), 'tan': mat('tan', '#a5743f', .6), 'die': mat('die', '#3a3d44', .2, 1.),
}
PARTS = []


def add(o, m):
    o.data.materials.append(M[m])
    PARTS.append(o)
    return o


def bevel(o, r, seg=2):
    b = o.modifiers.new('b', 'BEVEL')
    b.width, b.segments, b.limit_method = r, seg, 'ANGLE'
    return o


def soft(o, deg=40):
    for p in o.data.polygons:
        p.use_smooth = True
    o.data.set_sharp_from_angle(angle=math.radians(deg))
    return o


def box(loc, size, m, r=0., seg=2, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if r:
        bevel(o, r, seg)
    return add(o, m)


def cyl(loc, rad, h, m, r=0., rot=(0, 0, 0), v=32, top=None):
    if top is None:
        bpy.ops.mesh.primitive_cylinder_add(radius=rad, depth=h, location=loc, rotation=rot, vertices=v)
    else:
        bpy.ops.mesh.primitive_cone_add(radius1=rad, radius2=top, depth=h, location=loc, rotation=rot, vertices=v)
    o = soft(bpy.context.object)
    if r:
        bevel(o, r)
    return add(o, m)


def plate(w, h, d, rad, m, z, hole=None, r=.006, y=0., seg=10):
    """Rounded plate, optionally with a rectangular window: real parts are milled, not cubes."""
    def ring(w, h, rad):
        out = []
        for cx, cy, a0 in ((w / 2 - rad, h / 2 - rad, 0), (-w / 2 + rad, h / 2 - rad, 90),
                           (-w / 2 + rad, -h / 2 + rad, 180), (w / 2 - rad, -h / 2 + rad, 270)):
            for i in range(seg + 1):
                a = math.radians(a0 + 90 * i / seg)
                out.append((cx + rad * math.cos(a), cy + rad * math.sin(a)))
        return out
    c = bpy.data.curves.new('p', 'CURVE')
    c.dimensions, c.fill_mode, c.extrude = '2D', 'BOTH', d / 2 - r
    c.bevel_depth, c.bevel_resolution, c.offset = r, 1, -r
    for pts in [ring(w, h, rad)] + ([ring(*hole)] if hole else []):
        s = c.splines.new('POLY')
        s.points.add(len(pts) - 1)
        s.use_cyclic_u = True
        for q, p in zip(s.points, pts):
            q.co = (*p, 0, 1)
    o = bpy.data.objects.new('plate', c)
    bpy.context.collection.objects.link(o)
    o.location = (0, y, z)
    return add(o, m)


def wire(pts, m, rad, res=8, bev=2):
    c = bpy.data.curves.new('f', 'CURVE')
    c.dimensions, c.bevel_depth, c.bevel_resolution, c.resolution_u = '3D', rad, bev, res
    s = c.splines.new('NURBS')
    s.points.add(len(pts) - 1)
    s.use_endpoint_u, s.order_u = True, 4
    for q, p in zip(s.points, pts):
        q.co = (*p, 1)
    o = bpy.data.objects.new('f', c)
    bpy.context.collection.objects.link(o)
    return add(o, m)


def text(s, loc, size, m='silk', rot=0.):
    c = bpy.data.curves.new('t', 'FONT')
    c.body, c.size, c.extrude, c.resolution_u = s, size, .0006, 2
    o = bpy.data.objects.new('t', c)
    o.location, o.rotation_euler = loc, (0, 0, rot)
    bpy.context.collection.objects.link(o)
    return add(o, m)


# housing: milled tray, rubber feet, four M3 screws with hex sockets
plate(2.6, 1.8, .17, .10, 'anodised', .115, r=.012)
plate(2.6, 1.8, .05, .10, 'anodised', .215, hole=(2.44, 1.64, .05), r=.007)
for x in (-1.14, 1.14):
    for y in (-.74, .74):
        cyl((x, y, .015), .09, .03, 'plastic', .004)
        cyl((x, y, .236), .031, .026, 'alu', .006)
        cyl((x, y, .2495), .015, .002, 'plastic', v=6)
plate(2.42, 1.62, .016, .045, 'board', .208, r=.002)
T = .216  # board surface

# traces fan out from the socket at right angles with 45 degree corners, as a router would leave them
for i in range(44):
    a = -.30 + .0186 * (i // 2)
    s = 1 if i % 2 else -1
    x1, dy = R.uniform(.82, 1.08), a * 1.35
    xb = .49 + (.31 - abs(a)) * .42  # outer traces turn first, so none of them cross
    w = .0055
    wire_y = a + dy
    box((s * (.42 + xb) / 2, a, T + .0006), (xb - .42, w, .0012), 'gold')
    L = abs(dy) * math.sqrt(2)
    if L > .002:
        box((s * (xb + abs(dy) / 2), a + dy / 2, T + .0006), (L, w, .0012), 'gold',
            rot=(0, 0, math.atan2(dy, s * abs(dy))))
    x0 = xb + abs(dy)
    if x1 > x0:
        box((s * (x0 + x1) / 2, wire_y, T + .0006), (x1 - x0, w, .0012), 'gold')
    cyl((s * max(x1, x0), wire_y, T + .001), .011, .002, 'gold', v=14)

# socket: moulded frame, ceramic package, gold land pattern, latch bars
plate(.90, .84, .05, .03, 'plastic', .243, r=.006)
plate(.90, .84, .05, .03, 'plastic', .285, hole=(.68, .62, .015), r=.006)
for s in (-1, 1):
    box((s * .405, 0, .318), (.045, .52, .016), 'alu', .005)
    cyl((s * .405, -.30, .318), .018, .05, 'alu', .004, v=20)
    cyl((s * .405, .30, .318), .018, .05, 'alu', .004, v=20)
plate(.66, .60, .036, .012, 'ceramic', .286, r=.004)
plate(.40, .34, .012, .008, 'ceramic', .305, hole=(.31, .25, .006), r=.0015)
P = .3045
for i in range(24):
    for s in (-1, 1):
        x = -.276 + i * .024
        box((x, s * .272, P), (.011, .036, .002), 'gold')
        if abs(-.25 + i * .0217) < .27:
            box((s * .302, -.25 + i * .0217, P), (.036, .010, .002), 'gold')

die = box((0, 0, .303), (.26, .20, .0078), 'die')  # 26 x 20 x 0.775 mm
DIE_TOP = .3069
for i in range(40):  # wire bonds, 25 um drawn at 0.12 mm so they survive at this distance
    for s in (-1, 1):
        x = -.119 + i * .0061
        wire([(x, s * .0935, DIE_TOP), (x * 1.04, s * .108, .3145), (x * 1.16, s * .128, .3155), (x * 1.22, s * .148, .3112)], 'gold', .0006, 4, 1)

# fibre block glued to the edge of the die, eight leads
box((-.158, 0, .3085), (.055, .085, .016), 'glass', .002)
box((-.205, 0, .3085), (.045, .080, .020), 'plastic', .004)
for i in range(8):
    k = i - 3.5
    y0, ey = k * .009, k * .175
    wire([(-.18, y0, .310), (-.34, y0, .325), (-.56, k * .02, .44 + .012 * abs(k)), (-.95, k * .085, .54), (-1.30, k * .14, .44),
          (-1.62, ey * .97, .20), (-1.80, ey, .075), (-2.02, ey, .070), (-2.16, ey, .070)], 'fibre', .0095, 10, 3)
    rot = (0, -math.pi / 2, 0)
    cyl((-2.17, ey, .070), .017, .10, 'plastic', rot=rot, v=20, top=.026)
    for j in range(4):
        cyl((-2.14 - j * .022, ey, .070), .023 + j * .002, .009, 'plastic', .002, rot=rot, v=20)
    cyl((-2.255, ey, .070), .033, .07, 'alu', .004, rot=rot, v=24)
    box((-2.375, ey, .070), (.17, .074, .074), 'green', .009, 3)
    box((-2.375, ey, .110), (.10, .022, .012), 'green', .003)
    cyl((-2.475, ey, .070), .030, .04, 'alu', .003, rot=rot, v=24)
    cyl((-2.53, ey, .070), .0125, .09, 'white', .002, rot=rot, v=20)

# heatsink, drivers with gull-wing leads, passives
box((.90, .47, .235), (.50, .44, .026), 'alu', .004)
for i in range(13):
    box((.67 + i * .0383, .47, .325), (.010, .43, .16), 'alu', .002, 1)
for x, y, a, b in ((.70, -.12, .21, .21), (1.02, -.12, .15, .19), (.68, -.52, .26, .13), (-.78, -.56, .20, .20), (-.44, -.62, .13, .13), (.22, -.62, .18, .13), (-.80, .58, .24, .16)):
    box((x, y, .243), (a, b, .040), 'plastic', .005)
    cyl((x - a / 2 + .022, y + b / 2 - .022, .2632), .007, .0012, 'silk', v=14)
    n = max(5, round(b / .022))
    for j in range(n):
        yy = y - b / 2 + b * (j + .5) / n
        for s in (-1, 1):
            box((x + s * (a / 2 + .006), yy, .240), (.014, .008, .004), 'alu')
            box((x + s * (a / 2 + .014), yy, .229), (.004, .008, .024), 'alu')
            box((x + s * (a / 2 + .023), yy, .2185), (.018, .008, .004), 'alu')
for i in range(54):
    x, y = R.uniform(-1.1, 1.1), R.choice([-.74, -.40, .72, .40, -.34, .66]) + R.uniform(-.02, .02)
    if abs(x) < .5 and abs(y) < .46 or (x > .6 and .2 < y) or (x > 1.0 and y < -.3):
        continue
    w = R.choice([.020, .032])
    m = R.choice(['tan', 'ceramic', 'plastic'])
    box((x, y, .2235), (w * .56, w * .5, .013), m, .001, 1)
    for s in (-1, 1):
        box((x + s * w * .38, y, .2235), (w * .24, w * .52, .0135), 'alu', .001, 1)
# USB-C: a drawn steel shell with a tongue in it
u = plate(.090, .034, .075, .0165, 'alu', 0, hole=(.080, .025, .0122), r=.001)
u.rotation_euler, u.location = (math.pi / 2, 0, math.pi / 2), (1.205, -.42, .2375)
box((1.19, -.42, .2375), (.05, .066, .007), 'plastic', .001, 1)
for y in (-.60, -.70):  # two SMA jacks for the clock
    rot = (0, math.pi / 2, 0)
    box((1.17, y, .245), (.05, .064, .060), 'gold', .003)
    for j in range(7):
        cyl((1.205 + j * .012, y, .245), .0315, .006, 'gold', .002, rot=rot, v=24)
    cyl((1.24, y, .245), .028, .10, 'gold', rot=rot, v=24)
    cyl((1.2915, y, .245), .020, .002, 'white', rot=rot, v=20)
    cyl((1.294, y, .245), .006, .010, 'gold', rot=rot, v=12)
text('RETICLE', (-.34, .56, T), .15)
text('DK-1  1550 nm', (-.33, .49, T), .05)
text('CLK', (1.02, -.76, T), .040)
text('IN 1-8', (-1.10, .32, T), .040)

# one object, one light map
bpy.ops.object.select_all(action='DESELECT')
for o in PARTS:
    o.select_set(True)
bpy.context.view_layer.objects.active = PARTS[0]
bpy.ops.object.convert(target='MESH')
bpy.ops.object.join()
kit = bpy.context.object
kit.name = 'kit'
for l in list(kit.data.uv_layers):
    kit.data.uv_layers.remove(l)
kit.data.uv_layers.new(name='light')
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.0008, area_weight=.4, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')
print('TRIS', sum(len(p.vertices) - 2 for p in kit.data.polygons))

bpy.ops.mesh.primitive_plane_add(size=1, location=(-.4, 0, 0))
table = bpy.context.object
table.scale = (7, 5, 1)
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
table.name = 'table'
table.data.materials.append(mat('table', '#ffd400', .8))

w = bpy.data.worlds.new('room')
S.world = w
w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (1., .80, .30, 1)
w.node_tree.nodes['Background'].inputs[1].default_value = .55
L = bpy.data.lights.new('panel', 'AREA')
L.shape, L.size, L.size_y, L.energy, L.color = 'RECTANGLE', 1.6, 1.0, 95, (1, .95, .84)
key = bpy.data.objects.new('panel', L)
key.location = (-2.2, 2.4, 3.6)
key.rotation_euler = (Vector((0, 0, .2)) - key.location).to_track_quat('-Z', 'Y').to_euler()
bpy.context.collection.objects.link(key)

S.cycles.samples = SPP
S.cycles.use_denoising = False
S.cycles.max_bounces = 5


def bake(o, size, out):
    img = bpy.data.images.new(out, size, size, float_buffer=True)
    for s in o.material_slots:
        nt = s.material.node_tree
        n = nt.nodes.get('bake') or nt.nodes.new('ShaderNodeTexImage')
        n.name, n.image = 'bake', img
        nt.nodes.active = n
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=3, use_clear=True)
    a = np.empty(size * size * 4, np.float32)
    img.pixels.foreach_get(a)
    np.save(os.path.join(WORK, out + '.npy'), a.reshape(size, size, 4)[::-1, :, :3])


# metals have no diffuse, so bake every slot as a white dielectric and put the metal back after
keep = {}
for m in M.values():
    p = m.node_tree.nodes['Principled BSDF']
    keep[m.name] = p.inputs['Metallic'].default_value
    p.inputs['Metallic'].default_value = 0
bake(kit, SIZE, 'light')
bake(table, 1024, 'table')
kit.hide_render = True
bake(table, 1024, 'table-clear')
kit.hide_render = False
for m in M.values():
    m.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = keep[m.name]
    m.node_tree.nodes.remove(m.node_tree.nodes['bake'])
BLEND = os.path.join(HERE, 'kit.blend')
bpy.ops.wm.save_as_mainfile(filepath=BLEND, compress=False, relative_remap=True)
# Blender remembers the last folder it browsed; blank it in place, the field keeps its length.
home = os.path.expanduser('~').encode()
with open(BLEND, 'rb') as f:
    data = f.read()
with open(BLEND, 'wb') as f:
    f.write(data.replace(home, b'\0' * len(home)))
bpy.ops.object.select_all(action='DESELECT')
kit.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(WORK, 'kit-raw.glb'), use_selection=True, export_yup=False,
                          export_apply=True, export_meshopt_compression_enable=True)
print('DONE')


def ppm(name, a):
    a = np.clip(a * 255 + .5, 0, 255).astype(np.uint8)
    with open(os.path.join(WORK, name + '.ppm'), 'wb') as f:
        f.write(b'P6 %d %d 255\n' % (a.shape[1], a.shape[0]) + a.tobytes())


light = np.load(os.path.join(WORK, 'light.npy'))
scale = float(np.percentile(light[light.sum(2) > 0], 99.7))
x = np.clip(light / scale, 0, 1)
ppm('light', np.where(x <= .0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - .055))
shade = np.load(os.path.join(WORK, 'table.npy')) / np.maximum(np.load(os.path.join(WORK, 'table-clear.npy')), 1e-4)
ppm('shade', np.repeat(np.clip(shade.mean(2, keepdims=True), 0, 1), 3, 2))
print('LIGHT SCALE', scale)
