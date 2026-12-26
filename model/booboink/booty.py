"""The rear figure: skin, bottoms, cords and rig. Surface dimensions are in mm; build.py scales them to metres."""
import bpy
import numpy as np

from . import bikini
from .body import nearest, smoothstep as smooth

# Standing rear sections in mm. Height, half breadth and depth at the outer edge.
CONTOUR = np.array([
    [-240, 149, -16], [-192, 156.5, -6], [-145, 164.5, 4], [-112, 170.6, 10],
    [-87, 175.9, 14], [-64, 181.3, 16], [-37, 185.8, 17], [-10, 185, 16],
    [18, 178, 13], [47, 165, 10], [76, 153, 5], [112, 139, 0],
    [146, 124, -4], [180, 119, -5], [205, 121, -3], [240, 130, 0],
], dtype=float)
# Height, lateral position of the high point, depth there and drop to the midline.
BACK = np.array([
    [-240, 96, 82, 98], [-185, 94, 98, 103], [-147, 90, 105, 101], [-111, 82, 103, 96],
    [-65, 77, 107, 80], [-24, 74, 109, 66], [5, 70, 110, 54],
    [30, 66, 110, 36], [60, 58, 108, 18], [90, 48, 102, 9],
    [116, 37, 95, 5], [150, 30, 87, 5], [184, 27, 83, 5],
    [212, 26, 86, 5], [240, 28, 92, 6],
], dtype=float)
GLUTE = np.array([
    [-240, 0], [-145, 0], [-126, 0], [-113, -1], [-106, 5], [-98, 23],
    [-85, 44], [-69, 58], [-47, 66], [-22, 68], [4, 62], [26, 52],
    [52, 35], [80, 17], [110, 5], [145, 0], [240, 0],
], dtype=float)
LOWER_CHEEK = 6
FOLD_HEIGHT, FOLD_WIDTH = -97, 15
FOLD_START, FOLD_END = 46, 138
LEG_START = -116
THIGH_SLOPE, THIGH_BLEND = 0.25, 27
# baked shade under the cheeks, close to the fold of the bust: the crease, and the thigh below it (mm from the crease)
CREASE_SHADE, UNDER_SHADE, UNDER_FADE = 0.48, 0.21, (34, 14)
ENDS = -228, 228
HIP_ANGLE = np.pi + 0.32
SKIN_GRID, CLOTH_GRID = (84, 144), (82, 52)
# the page finds the bones by these names
JOINTS = ("root", "hip_L", "hip_R", "follow_L", "follow_R")
AXIS_X, AXIS_DEPTH = 0.079, 0.089
HIP_BLEND = 38
WAIST = 45
PANEL = 0.80
PANEL_ANGLE = np.arccos(1 - 2 * PANEL)
CENTRE_DIP, DIP_WIDTH = 7, 13
DIP_FADE = (-104, -45, -23, 39)
KNOT_ANGLE, KNOT_HEIGHT = 2.75, 83
# js/cloth.js and js/christmas.js count the rings of a loose cord and of the stopper knot that holds the bell
TAIL_RINGS = 28
BELL_LENGTH, BELL_SPREAD, BELL_LIFT = 49, -0.54, 4
BELL_SEAT, BELL_STEP = (138, -126, 42), (1.55, 0.65, -1.05)
STOPPER = (1.23, 1.51, 1.30, 0.55)
LEG_LINE = np.array([
    [0, -119], [0.075, -114], [0.132, -92], [0.228, -45], [0.355, -7],
    [0.46, 16], [0.58, 35], [0.69, 48], [PANEL, 58],
])
# Height and depth of the stretched centre of the panel, in mm.
KNIT = np.array([
    [-124, 8], [-114, 32], [-105, 51], [-95, 78], [-85, 103], [-72, 125],
    [-56, 141], [-38, 151], [-20, 154], [0, 150], [17, 142], [34, 133],
    [48, 124], [77, 102],
])
HEM = bikini.HEM_WIDTH * 1000
PANEL_THICKNESS = 0.002
# what the stills look at, in metres, and their lens
STILL_TARGET, STILL_LENS_MM = (0.0, -0.075, 0.0), 65.0


def bell(t):
    return np.exp(-t * t)


def profile(table, z):
    h, value = table[:, 0], table[:, 1:].T
    i = np.clip(np.searchsorted(h, z) - 1, 0, len(h) - 2)
    step = h[i + 1] - h[i]
    t = (z - h[i]) / step
    slope = np.gradient(value, h, axis=1)
    a, b = value[:, i], value[:, i + 1]
    tangents = (1 - t) * slope[:, i] - t * slope[:, i + 1]
    return a + (b - a) * t**2 * (3 - 2 * t) + step * t * (1 - t) * tangents


def edges(f):
    f = np.minimum(f, PANEL)
    low, = profile(LEG_LINE, f)
    return low, WAIST + 27 * (f / PANEL)**1.85


def surface(theta, z, cloth):
    """Two half sections meet along the spine and separate below the seat."""
    f = 0.5 * (1 - np.cos(theta))
    side = np.where(theta > np.pi, -1, 1)
    width, flank = profile(CONTOUR, z)
    # Start tangent to the midline and ease into the angle of the inner thigh.
    drop = np.maximum(LEG_START - z, 0)
    gap = 0 if cloth else THIGH_SLOPE * (np.hypot(drop, THIGH_BLEND) - THIGH_BLEND)
    x = gap + (width - gap) * f
    centre, base, medial = profile(BACK, z)
    _, high = edges(f)
    arch = 17 * smooth(68, -16, x) + 0.0035 * np.maximum(x - 79, 0)**2
    seat_z = z - arch * smooth(-27, -96, z)
    rise, = profile(GLUTE, seat_z)
    # The fold ends before the outer hip, where the contour flows into the thigh.
    fold = smooth(FOLD_END, FOLD_START, x)
    lateral = 68 * bell((z + 29) / 79)
    rise += (lateral - rise) * (1 - fold) * smooth(3, -23, z)
    inner = (x - gap) / (centre - gap)
    outer = np.maximum(0, (x - centre) / (width - centre))
    outer_curve = side * np.sqrt(np.maximum(0, 1 - outer**2))
    inner_curve = np.sqrt(np.maximum(0, 1 - np.maximum(0, 1 - inner)**2))
    inner_curve += (smooth(0, 1, inner) - inner_curve) * smooth(-38, 45, z)
    depth = flank + (base + rise - flank) * outer_curve - medial * (1 - inner_curve)
    depth -= 3.4 * bell((x - 44) / 12) * bell((z - 98) / 14)
    depth -= 1.4 * bell((x - 96) / 29) * bell((z - 31) / 34)
    depth += 2.8 * bell((x - 113) / 34) * bell((z - 76) / 27)
    leg = smooth(-91, -170, z)
    depth += leg * (6 * bell((inner - 0.43) / 0.36) - 1.5 * bell((inner - 0.73) / 0.24))
    tuck = (8 + 6 * smooth(0, 53, x)) * fold * bell((seat_z - FOLD_HEIGHT) / FOLD_WIDTH)
    fullness = LOWER_CHEEK * smooth(62, 116, x) * smooth(-25, -86, z) * smooth(-130, -86, z)
    depth += fullness * outer_curve
    x += 0.45 * fullness * outer**2
    height = z - tuck - 0.5 * fullness * outer_curve**2
    if cloth:
        height += 17 * smooth(-92, -127, z) * bell(x / 36)
    top = high - z
    panel = smooth(PANEL_ANGLE + 0.045, PANEL_ANGLE - 0.02, theta)
    tension = 1.25 * bell(top / 7) * panel
    depth -= tension * outer_curve
    x -= tension * smooth(0.44, 1, f)
    if cloth:
        # Hold the knit at the hem and let the skin support it over the two high points.
        middle, = profile(KNIT, z)
        crest, = profile(GLUTE, z)
        drape = middle + (base + crest - middle) * smooth(0, 1, inner)
        bottom, lower, upper, waist = DIP_FADE
        drape -= CENTRE_DIP * bell(x / DIP_WIDTH) * smooth(bottom, lower, z) * smooth(waist, upper, z)
        clearance = drape - depth
        blend = 4 + 9 * smooth(-36, -84, z) * smooth(38, 10, x)
        lift = np.maximum(0, clearance) + np.maximum(0, blend - np.abs(clearance))**2 / (4 * blend)
        depth += lift * smooth(1.0, 0.63, inner)
    below = FOLD_HEIGHT - 12 - seat_z
    shade = 1 - CREASE_SHADE * fold * bell(below / 10)
    shade *= 1 - UNDER_SHADE * fold * smooth(-4, 6, below) * smooth(*UNDER_FADE, below)
    shade *= 1 - 0.30 * bell((z + 118) / 38) * bell(x / 36)
    shade *= 1 - 0.83 * smooth(53, -32, z) * np.exp(-(x + gap) / 13)
    shade *= 1 - 0.89 * smooth(-80, -104, z) * bell(x / 7)
    return np.stack((x, -depth, height), axis=-1), shade


def unit(v):
    return v / np.maximum(1e-9, np.linalg.norm(v, axis=-1, keepdims=True))


def weights(p):
    x, depth, z = p[:, 0], -p[:, 1], p[:, 2]
    left = smooth(-33, 33, x)
    # Fade the pull below the waistband so the back and ties stay on the root.
    blend = HIP_BLEND * smooth(103, 175, np.abs(x))
    anchored = smooth(-168, -45 + blend, z) * smooth(WAIST - 2, -57 - blend, z)
    movement = anchored * smooth(0, 147, depth) * (0.62 + 0.38 * smooth(0, 68, np.abs(x)))
    follow = 0.82 * smooth(33, 76, np.abs(x)) * smooth(75, 157, depth) * smooth(57, -35, z)
    main, lag = movement * (1 - follow), movement * follow
    return np.stack([1 - movement, main * left, main * (1 - left), lag * left, lag * (1 - left)], axis=1)


def skeleton():
    arm = bpy.data.armatures.new("hips")
    ob = bpy.data.objects.new("hips", arm)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    root = arm.edit_bones.new(JOINTS[0])
    root.head, root.tail = (0, 0, 0), (0, 0, 0.06)
    for i, side in enumerate((1, -1)):
        x = AXIS_X * side
        joint = arm.edit_bones.new(JOINTS[i + 1])
        joint.head, joint.tail = (x, -AXIS_DEPTH, -0.006), (x, -0.138, -0.026)
        joint.parent = root
        lag = arm.edit_bones.new(JOINTS[i + 3])
        lag.head, lag.tail = joint.tail, (x, -0.164, -0.044)
        lag.parent = joint
    bpy.ops.object.mode_set(mode="OBJECT")
    return ob


def bind(ob, arm, shares):
    for joint, values in zip(JOINTS, shares.T):
        group = ob.vertex_groups.new(name=joint)
        for i in np.flatnonzero(values):
            group.add((int(i),), float(values[i]), "REPLACE")
    ob.parent = arm
    ob.modifiers.new("rig", "ARMATURE").object = arm


def cord_points(angle, height):
    p = surface(angle, height, False)[0]
    du = surface(angle + 0.002, height, False)[0] - p
    dv = surface(angle, height + 0.2, False)[0] - p
    return p + 1.85 * unit(np.cross(du, dv))


def spline(points, steps=6):
    path = np.array(points, dtype=float)
    table = np.column_stack((np.arange(len(path)), path))
    sample = np.linspace(0, len(path) - 1, steps * (len(path) - 1) + 1)
    return profile(table, sample).T


def ties():
    paths, radii, tails = [], [], []
    for side in (-1, 1):
        def add(path, radius=1):
            paths.append(path * [side, 1, 1])
            radii.append(np.broadcast_to(radius, (len(path),)))

        t = np.linspace(0, 1, 36)
        for edge in (61, 69):
            angle = PANEL_ANGLE - 0.015 + (KNOT_ANGLE - PANEL_ANGLE + 0.015) * t
            add(cord_points(angle, edge + (KNOT_HEIGHT - edge) * t))
        add(cord_points(KNOT_ANGLE + t * (HIP_ANGLE - KNOT_ANGLE), KNOT_HEIGHT + 7 * t), 1.16)
        knot = cord_points(np.array(KNOT_ANGLE), np.array(KNOT_HEIGHT)) + [2, -3, 0]
        def loop(points, radius):
            line = spline(points)
            line[:, 2] += side * line[:, 0] * 0.11
            add(knot + line, radius)

        loop([(0, 0, 0), (-6, -15, 8), (-15, -31, 15), (-19, -38, 11),
              (-16, -37, 6), (-8, -24, 3), (0, -2, -1)], 0.97)
        loop([(0, 0, 0), (9, -5, 8), (23, -9, 10), (27, -9, 5),
              (23, -10, 1), (13, -8, 2), (0, 0, 0)], 0.98)
        end = np.linspace(0, 1, TAIL_RINGS)
        short = (BELL_LENGTH, BELL_SPREAD, True) if side > 0 else (47, -0.24, False)
        for length, spread, pendant in [(64 + 4 * side, 0.26, False), short]:
            a = KNOT_ANGLE + spread * (1 - (1 - end)**2) + 0.047 * np.sin(7 * end + side) * end
            tail = cord_points(a, KNOT_HEIGHT - end * length)
            tail[:, 0] += 2.4 * (1 - end)**3 + 2 * end**6
            tail[:, 1] -= 1 + 5 * (1 - end)**2 + 5 * end**6
            tails.append(len(paths))
            radius = 0.98 + 0.53 * bell((end - 0.93) / 0.047)
            if pendant:
                tail[:, 1] -= BELL_LIFT * np.sin(np.pi * end)**2
                # Keep the cord straight through the brass ring before it widens into the knot.
                offset = np.arange(TAIL_RINGS) - (TAIL_RINGS - len(STOPPER) - 1.5)
                seat = BELL_SEAT + offset[:, None] * BELL_STEP
                tail += (seat - tail) * smooth(0.5, 0.78, end)[:, None]
                radius[:-len(STOPPER)] = 0.98
                radius[-len(STOPPER):] = STOPPER
            add(tail, radius)
        loop([(-4, -1, -1), (-3, -5, 3), (0, -6, 4), (4, -4, 0),
              (3, -4, -3), (0, -6, -4), (-4, -5, 0), (-1, -7, 3), (2, -7, -2)], 1.24)
    return paths, radii, tails


def ring_order(paths):
    # Blender stores cap pairs in reverse order before the spline rings.
    return np.vstack([p[[-1, 0]] for p in reversed(paths)] + paths)


def dress(p, z, theta):
    flat = p.reshape(-1, 3)
    top = nearest(flat, p[-1])[1].reshape(z.shape)
    rim = nearest(flat, p[0])[1].reshape(z.shape)
    edge = np.minimum(top, rim)
    normal = unit(np.cross(np.gradient(p, axis=1), np.gradient(p, axis=0)))
    normal[..., 0] *= smooth(0, 8, np.abs(p[..., 0]))
    roll = np.sin(np.pi * np.minimum(edge / HEM, 1))**2
    run = (PANEL_ANGLE - theta) * 105
    pleats = np.zeros_like(run)
    for c, k, length in ((4, 0.15, 34), (8, 0.30, 45), (11, 0.53, 29)):
        pleats += bell((top - c - k * run) / (1.7 + 0.045 * run)) * bell(run / length)
    height = 1.6 + 0.85 * roll + 1.95 * pleats * smooth(1, 6, edge)
    p += normal * height[..., None]
    p[[0, -1]] -= normal[[0, -1]] * 1.15
    across = np.cumsum(np.linalg.norm(np.diff(p[-1], axis=0), axis=1))
    u = np.broadcast_to(np.r_[0, across] - across[-1] / 2, z.shape)
    uv = np.stack((u, z), axis=2) * 0.001
    trim = np.stack((edge, top, np.zeros_like(z)), axis=2)
    return uv, (trim * 0.001 / [*bikini.TRIM_RANGE, 1]).clip(0, 1)


def quads(grid):
    return np.stack((grid[:-1, :-1], grid[:-1, 1:], grid[1:, 1:], grid[1:, :-1]), axis=-1)


def skin(contacts):
    """The skin, shaded where the bikini touches it: vertices, quads, baked shade and bone weights."""
    cols, rows = SKIN_GRID
    t = np.linspace(-1, 1, 2 * cols + 1)
    t[cols] = 0
    t = np.insert(t * HIP_ANGLE, cols, -0.0)
    theta, v = np.meshgrid(np.abs(t), np.linspace(0, 1, rows + 1))
    z = ENDS[0] + v * (ENDS[1] - ENDS[0])
    p, shade = surface(theta, z, False)
    p[..., 0] = np.copysign(p[..., 0], t)
    shares = weights(p.reshape(-1, 3))
    shade = shade.ravel() * bikini.contact_shade(p.reshape(-1, 3) / 1000, [path / 1000 for path in contacts])
    # The two halves share their midline above the legs and part below it.
    grid = np.arange(v.size).reshape(v.shape)
    joined = z[:, cols] >= LEG_START
    grid[joined, cols + 1] = grid[joined, cols]
    faces = np.delete(quads(grid), cols, axis=1)
    return p.reshape(-1, 3), faces.reshape(-1, 4), shade, shares


def bottoms():
    """The panel: vertices, quads, weave, trim distances, simulation chart, bone weights and the two hems."""
    cols, rows = CLOTH_GRID
    t = np.linspace(-1, 1, 2 * cols + 1)
    t[cols] = 0
    # Even spacing across the panel avoids subpixel triangles along the centre.
    t = np.sign(t) * np.arccos(1 - 2 * PANEL * np.abs(t))
    theta, v = np.meshgrid(np.abs(t), np.linspace(0, 1, rows + 1))
    low, high = edges(0.5 * (1 - np.cos(theta)))
    v -= 0.64 * np.sin(2 * np.pi * v) / (2 * np.pi)
    z = low + v * (high - low)
    p = surface(theta, z, True)[0]
    p[..., 0] = np.copysign(p[..., 0], t)
    under = surface(theta, z, False)[0]
    under[..., 0] *= np.sign(t)
    shares = weights(under.reshape(-1, 3))
    weave, trim = dress(p, z, theta)
    chart = np.stack((np.sign(t) * (1 - np.cos(theta)) / (4 * PANEL) + 0.5, 1 - v), axis=2)
    faces = quads(np.arange(v.size).reshape(v.shape))
    return (p.reshape(-1, 3), faces.reshape(-1, 4), weave.reshape(-1, 2), trim.reshape(-1, 3), chart.reshape(-1, 2),
            shares, [p[0], p[-1]])


def rings(paths, tails):
    """The centre of every cord ring in mesh order, and its simulation chart: which loose end, and how far down it."""
    chart = [np.zeros((len(p), 2)) for p in paths]
    for strand, i in enumerate(tails, 1):
        chart[i][:, 0] = strand
        chart[i][:, 1] = 1 - np.linspace(0, 1, len(paths[i]))
    return ring_order(paths), ring_order(chart)
