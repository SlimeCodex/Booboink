"""Bust as a signed distance field in metres: +x subject's left, -y front, +z up, origin on the midline at bust height."""
import math

import numpy as np

SKIN_STEP = 0.004
# Nominal lengths across half the chest and along the torso, in metres.
GRID_SPAN = (0.24, 0.36)
BEND_RADIUS = 0.014
RAY_LIMIT, RAY_STEPS = 0.24, 22
Z_TOP, Z_BOTTOM, Y_BACK = 0.165, -0.135, 0.02

# z, half width, half depth, y centre of each chest wall section
CHEST = np.array([
    (-0.19, 0.120, 0.086, -0.006),
    (-0.12, 0.126, 0.090, -0.002),
    (-0.05, 0.136, 0.096, 0.004),
    (0.02, 0.142, 0.098, 0.010),
    (0.09, 0.141, 0.094, 0.018),
    (0.15, 0.149, 0.086, 0.024),
    (0.21, 0.140, 0.078, 0.030),
])
SECTION_POWER = 2.4
PROFILE_SMOOTH = 0.03

BREAST_X, BREAST_Z, BREAST_EMBED = 0.082, 0.0, 0.022
BREAST_RX, BREAST_RY, BREAST_RZ_TOP, BREAST_RZ_BOTTOM = 0.078, 0.078, 0.075, 0.064
BREAST_YAW = math.radians(8.0)
# how far the apex hangs below the centre: the part that grows evenly from the chest, and the part that grows late
BREAST_DROOP, BREAST_SAG = 0.012, 0.005
# smooth union radius in the under-fold and on the upper slope, and its factor at the midline and on the outer flank;
# then the z range (off the breast centre) and the two x ranges over which each one changes
BLEND_FOLD, BLEND_UPPER, BLEND_MEDIAL, BLEND_LATERAL = 0.012, 0.093, 0.36, 0.66
BLEND_RISE, BLEND_SPREAD, BLEND_FLANK = (-0.045, 0.065), (-0.01, 0.13), (0.10, 0.155)
UPPER_TAPER, TAPER_SPAN = 0.075, (0.0, 0.077)
# midline below the bust: the furrow running down (depth, half width, z where it starts, z where it is full) and
# the epigastric fossa under the breastbone (depth, half width, z centre, half height)
FURROW = (0.003, 0.020, 0.0, -0.065)
FOSSA = (0.002, 0.028, -0.095, 0.032)
# jiggle weight by distance from the breast axis, in base radii: full inside the first, none beyond the second;
# and by depth along the axis in metres: none behind the first, full in front of the second
WEIGHT_FULL, WEIGHT_NONE = 0.75, 1.45
# the skin under the fold is held to the ribs and hardly moves: straight below the mound the weight ends at this
# radius. The cosine of the direction to straight up says where: tight below the first, wide above the second.
WEIGHT_NONE_LOW, WEIGHT_LOW_SPAN = 1.05, (-0.8, -0.2)
WEIGHT_DEPTH = (-0.07, -0.02)
# share of that weight that goes to the tip bone, by depth along the axis in metres: none behind the first, all of
# it from the second, the apex
TIP_DEPTH = (0.02, BREAST_RY)
OCCLUSION_STRENGTH = 0.7
# occlusion probes along the normal: distance and weight
OCCLUSION = ((0.004, 0.35), (0.010, 0.25), (0.020, 0.20), (0.035, 0.12), (0.050, 0.08))
NEAREST_CHUNK = 4000
PROJECT_ROUNDS = 6

_ZU = np.arange(CHEST[0, 0], CHEST[-1, 0] + 1e-9, 0.02)
_VU = np.stack([np.interp(_ZU, CHEST[:, 0], CHEST[:, i]) for i in (1, 2, 3)], axis=1)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b + (a - b) * h - k * h * (1.0 - h)


def profile(z):
    """Half width, half depth and y centre of the chest wall section at z."""
    z = np.asarray(z, dtype=np.float64)
    w = np.exp(-(((z[..., None] - _ZU) / PROFILE_SMOOTH) ** 2))
    return [(w * _VU[:, i]).sum(-1) / w.sum(-1) for i in range(3)]


def front(z):
    """y of the chest wall on the midline at height z."""
    _, b, yc = profile(z)
    return float(yc - b)


def wall(x, y, z):
    a, b, yc = profile(z)
    n = SECTION_POWER
    u, v = np.abs(x) / a, np.abs(y - yc) / b
    q = np.maximum((u ** n + v ** n) ** (1.0 / n), 1e-3)
    g = q ** (1.0 - n) * np.hypot(u ** (n - 1.0) / a, v ** (n - 1.0) / b) + 1e-9
    return np.maximum((q - 1.0) / g, -0.08)


def breast_centre(side=1):
    return np.array([side * BREAST_X, front(BREAST_Z) + BREAST_EMBED, BREAST_Z])


def level_axes(side=1):
    """Level forward and outward unit vectors of one breast, before it hangs."""
    c, s = math.cos(BREAST_YAW), math.sin(BREAST_YAW)
    return np.array([side * s, -c, 0.0]), np.array([side * c, s, 0.0])


def breast_axes(side=1):
    """Forward (from the centre through the apex), outward and up unit vectors of one breast."""
    level, out = level_axes(side)
    fwd = level * BREAST_RY - np.array([0.0, 0.0, BREAST_DROOP + BREAST_SAG])
    fwd /= np.linalg.norm(fwd)
    return fwd, out, np.cross(fwd, out) * side


def breast(x, y, z):
    """Teardrop for the +x side: an ellipsoid with a longer upper half, sheared down toward the apex."""
    cx, cy, cz = breast_centre()
    fwd, out = level_axes()
    qr = (x - cx) * out[0] + (y - cy) * out[1]
    qf = (x - cx) * fwd[0] + (y - cy) * fwd[1]
    t = np.maximum(qf, 0.0) / BREAST_RY
    qu = (z - cz) + BREAST_DROOP * t + BREAST_SAG * t ** 2
    qf = qf * (1.0 + UPPER_TAPER * smoothstep(*TAPER_SPAN, qu))
    rz = np.where(qu > 0, BREAST_RZ_TOP, BREAST_RZ_BOTTOM)
    k0 = np.sqrt((qr / BREAST_RX) ** 2 + (qf / BREAST_RY) ** 2 + (qu / rz) ** 2)
    k1 = np.sqrt((qr / BREAST_RX ** 2) ** 2 + (qf / BREAST_RY ** 2) ** 2 + (qu / rz ** 2) ** 2) + 1e-9
    return k0 * (k0 - 1.0) / k1


def cut(x, y, z):
    """Distance past the planes that crop the patch: top, bottom and back."""
    return np.maximum(np.maximum(z - Z_TOP, Z_BOTTOM - z), y - Y_BACK)


def fields(x, y, z):
    """Cropped chest wall and full body, plus the uncut skin for sampling the mesh at its open edges."""
    x, y, z = (np.asarray(v, dtype=np.float64) for v in (x, y, z))
    depth, width, start, full_at = FURROW
    dent = depth * np.exp(-((x / width) ** 2)) * smoothstep(start, full_at, z)
    depth, width, centre, height = FOSSA
    dent = dent + depth * np.exp(-((x / width) ** 2) - ((z - centre) / height) ** 2)
    chest = wall(x, y, z) + dent
    k = BLEND_FOLD + (BLEND_UPPER - BLEND_FOLD) * smoothstep(BREAST_Z + BLEND_RISE[0], BREAST_Z + BLEND_RISE[1], z)
    full = chest
    for s in (1.0, -1.0):
        across = BLEND_MEDIAL + (1.0 - BLEND_MEDIAL) * smoothstep(*BLEND_SPREAD, s * x)
        across = across * (1.0 + (BLEND_LATERAL - 1.0) * smoothstep(*BLEND_FLANK, s * x))
        full = smin(full, breast(s * x, y, z), k * across)
    crop = cut(x, y, z)
    return {"chest": np.maximum(chest, crop), "full": np.maximum(full, crop), "skin": full}


def sdf(p, key="full"):
    """Distance of points (N, 3) to the named field."""
    return fields(p[:, 0], p[:, 1], p[:, 2])[key]


def grad(p, key="full", eps=5e-4):
    """Unit gradient of the named field at points (N, 3)."""
    g = np.empty_like(p)
    for i in range(3):
        e = np.zeros(3)
        e[i] = eps
        g[:, i] = sdf(p + e, key) - sdf(p - e, key)
    return g / (np.linalg.norm(g, axis=1, keepdims=True) + 1e-12)


def jiggle_weight(p, side):
    """1 over the mound, fading out on the chest skin around it; equal on both sides of the fold, so it stays shut."""
    d = p - breast_centre(side)
    fwd, out, up = breast_axes(side)
    qr, qf, qu = d @ out, d @ fwd, d @ up
    across, along = qr / BREAST_RX, qu / np.where(qu > 0, BREAST_RZ_TOP, BREAST_RZ_BOTTOM)
    rho = np.hypot(across, along)
    wide = smoothstep(*WEIGHT_LOW_SPAN, along / np.maximum(rho, 1e-9))
    none = WEIGHT_NONE_LOW + (WEIGHT_NONE - WEIGHT_NONE_LOW) * wide
    return smoothstep(none, WEIGHT_FULL, rho) * smoothstep(*WEIGHT_DEPTH, qf)


def tip_share(p, side):
    """0 at the base of the mound rising to 1 at its apex: how much of the jiggle weight the tip bone takes."""
    return smoothstep(*TIP_DEPTH, (p - breast_centre(side)) @ breast_axes(side)[0])


def nearest(p, samples):
    """Index and distance of the nearest sample for each point, in chunks to keep memory flat."""
    index, dist = np.empty(len(p), dtype=np.int64), np.empty(len(p))
    for i in range(0, len(p), NEAREST_CHUNK):
        d = np.linalg.norm(p[i:i + NEAREST_CHUNK, None, :] - samples[None, :, :], axis=2)
        index[i:i + NEAREST_CHUNK], dist[i:i + NEAREST_CHUNK] = d.argmin(axis=1), d.min(axis=1)
    return index, dist


def occlusion(p, n):
    """1 in the open, toward 0 in the fold and the cleavage: how much of the space along the normal is free."""
    occ = np.zeros(len(p))
    for h, w in OCCLUSION:
        occ += w * np.clip((h - sdf(p + n * h)) / h - 0.05, 0.0, 1.0)
    return 1.0 - OCCLUSION_STRENGTH * occ


def radial_section(angle, z, slope=0):
    """Intersect rays from the back plane with the skin, before cropping."""
    x, y = np.sin(angle), -np.cos(angle)
    lo, hi = 0.0, RAY_LIMIT
    for _ in range(RAY_STEPS):
        r = (lo + hi) / 2
        inside = fields(r * x, Y_BACK + r * y, z + r * slope)["skin"] < 0
        lo, hi = np.where(inside, r, lo), np.where(inside, hi, r)
    return (lo + hi) / 2


def resample(lines, steps):
    """Space each row by arc length, counting changes in normal so the grid follows tight folds."""
    normals = grad(lines.reshape(-1, 3), "skin").reshape(lines.shape)
    delta = np.diff(lines, axis=1)
    bend = BEND_RADIUS * np.diff(normals, axis=1)
    lengths = np.sqrt(np.sum(delta**2 + bend**2, axis=2))
    distance = np.cumsum(lengths, axis=1)
    result = np.empty((len(lines), steps + 1, 3))
    for row, (points, arc) in enumerate(zip(lines, distance)):
        samples = np.linspace(0, arc[-1], steps + 1)
        knots = np.r_[0, arc]
        for axis in range(3):
            result[row, :, axis] = np.interp(samples, knots, points[:, axis])
    return result


def mesh(step=SKIN_STEP):
    """One welded grid of quads from the lower cut to the top and around both sides of the bust."""
    if not 0 < step <= min(GRID_SPAN):
        raise ValueError("Skin spacing must be positive and fit within the grid span")
    cols, rows = (round(length / step) for length in GRID_SPAN)
    angle = np.linspace(0, np.pi / 2, 2 * cols + 1)
    ends = np.array([[Z_BOTTOM], [Z_TOP]])
    low, high = np.arctan2(ends, radial_section(angle, ends))
    slope = np.tan(np.linspace(low, high, 2 * rows + 1))
    r = radial_section(angle, 0, slope)
    half = np.stack([r * np.sin(angle), Y_BACK - r * np.cos(angle), r * slope], axis=2)
    half = resample(half, cols)
    half = resample(half.transpose(1, 0, 2), rows).transpose(1, 0, 2)

    # Fit each side to the original field after interpolation, sharing the column at the midline.
    p = np.concatenate([half[:, :0:-1] * [-1, 1, 1], half], axis=1).reshape(-1, 3)
    grid = p.reshape(rows + 1, 2 * cols + 1, 3)
    for _ in range(PROJECT_ROUNDS):
        p -= sdf(p, "skin")[:, None] * grad(p, "skin")
        grid[:, cols, 0] = 0
        grid[:, [0, -1], 1] = Y_BACK
        grid[[0, -1], :, 2] = ends
    index = np.arange(len(p)).reshape(rows + 1, 2 * cols + 1)
    faces = np.stack([index[:-1, :-1], index[:-1, 1:], index[1:, 1:], index[1:, :-1]], axis=2).reshape(-1, 4)
    # Blender splits quads from corner 0 to 2. Give it the shorter diagonal.
    a, b, c, d = p[faces.T]
    flip = np.linalg.norm(a - c, axis=1) > np.linalg.norm(b - d, axis=1)
    faces[flip] = np.roll(faces[flip], 1, axis=1)
    return p, faces
