"""Triangle bikini top laid on the body field: two cups traced from each breast centre, strings pushed onto the skin."""
import numpy as np

from . import body

# cup corners in the breast chart, radians off the forward axis: (outward, up)
APEX, INNER, OUTER = (0.0, 1.26), (-0.92, -0.67), (1.0, -0.67)
APEX_HALF_WIDTH = 0.038
SIDE_BOW, BOTTOM_BOW = -0.024, 0.08
CUP_OFFSET, CUP_THICKNESS = 0.0006, 0.0016
HEM_WIDTH, HEM_RISE = 0.0055, 0.00085
# Each fold has a fractional position, a slope, then a width and length in metres.
GATHERS = ((0.12, 0.32, 0.0038, 0.022), (0.23, 0.29, 0.0032, 0.034), (0.32, 0.17, 0.0045, 0.026),
           (0.48, -0.04, 0.0042, 0.019), (0.64, -0.23, 0.0037, 0.029), (0.74, -0.35, 0.0034, 0.038),
           (0.86, -0.42, 0.0041, 0.025))
GATHER_RISE = 0.0015
STRAP_RISE, STRAP_LENGTH = 0.00095, 0.036
# grid of a cup in metres: this fine along its edges, where the hem and its stitches are, growing by the factor per
# step to this coarse inside
CUP_STEP, CUP_GROWTH = (0.0015, 0.003), 1.3
STRING_R = 0.0021
# a cord thins where it runs into a cup corner: radius factor at the corner, and the length over which it fills out
TAPER = (0.72, 0.004)
# the centre tie comes first among the ties from strings(): it hangs free, the others lie on the skin
CENTRE_TIE = 0
# points along the centre tie, a neck tie and a side band
STRING_POINTS = (24, 50, 40)
# how far the top end of a neck tie sits below the crop and in front of the skin
NECK_INSET = 0.004
# Contact shade beside cords and hems fades between two distances in cord radii. Under two skin grid steps it shows teeth.
CONTACT_SHADE = 0.38
CONTACT_FADE = (4.8, 0.4)
# the page reads these back: distance to the cup edge and to its bottom edge, stored as 0..1 over these ranges
TRIM_RANGE = (0.02, 0.04)
NECK_X = 0.058


def trace(origin, dirs, offset):
    """First point along each ray from origin where the body field reaches offset."""
    r = np.linspace(0.01, 0.20, 160)
    p = origin + dirs[:, None, :] * r[None, :, None]
    f = body.sdf(p.reshape(-1, 3)).reshape(len(dirs), -1) - offset
    i = np.maximum(np.argmax(f > 0, axis=1), 1)
    lo, hi = r[i - 1], r[i]
    for _ in range(24):
        mid = (lo + hi) / 2
        inside = body.sdf(origin + dirs * mid[:, None]) - offset < 0
        lo, hi = np.where(inside, mid, lo), np.where(inside, hi, mid)
    return origin + dirs * hi[:, None]


def steps(length):
    """Positions 0..1 along a length in metres: CUP_STEP[0] apart at both ends, growing to CUP_STEP[1] inside."""
    half, step = [0.0], CUP_STEP[0]
    while half[-1] < length / 2:
        half.append(half[-1] + step)
        step = min(step * CUP_GROWTH, CUP_STEP[1])
    half = np.array(half) / half[-1] / 2
    return np.concatenate([half, 1.0 - half[-2::-1]])


def relief(s, side, edge, low, weave):
    """Rounded binding, gathers at the lower cord and tension folds at the neck strap."""
    rolled = np.sin(np.pi * np.minimum(edge / HEM_WIDTH, 1.0)) ** 2
    pleat = np.zeros_like(edge)
    span = body.BREAST_RX * (OUTER[0] - INNER[0])
    for centre, slope, width, length in GATHERS:
        x = (s - centre) * span - (slope + side * 0.09) * low
        pleat += np.exp(-(x / width) ** 2 - (low / length) ** 2)
    down = body.BREAST_RX * APEX[1] - weave[:, 1]
    across = weave[:, 0] - down * (0.04 + side * 0.035)
    width = 0.0018 + down * 0.055
    pull = np.exp(-((np.abs(across) - 0.17 * down) / width) ** 2 - (down / STRAP_LENGTH) ** 2)
    folds = GATHER_RISE * pleat + STRAP_RISE * pull
    return HEM_RISE * rolled + body.smoothstep(HEM_WIDTH, 0.012, edge) * folds


def cup(side):
    """Outer face of one cup: vertices, quads, corner points (on its inner face), fabric coordinates, trim distances."""
    s, t = np.meshgrid(steps(body.BREAST_RX * (OUTER[0] - INNER[0])), steps(body.BREAST_RX * (APEX[1] - INNER[1])),
                       indexing="ij")
    ns, nt = s.shape[0] - 1, s.shape[1] - 1
    apex, inner, outer = (np.array(c) for c in (APEX, INNER, OUTER))
    bow = SIDE_BOW * np.sin(np.pi * t)
    lu = inner[0] + (apex[0] - APEX_HALF_WIDTH - inner[0]) * t + bow
    ru = outer[0] + (apex[0] + APEX_HALF_WIDTH - outer[0]) * t - bow
    lv = inner[1] + (apex[1] - inner[1]) * t
    rv = outer[1] + (apex[1] - outer[1]) * t
    u = lu + (ru - lu) * s
    v = lv + (rv - lv) * s - BOTTOM_BOW * np.sin(np.pi * s) ** 2 * (1 - t) ** 2
    theta, phi = np.hypot(u, v).ravel(), np.arctan2(v, u).ravel()
    fwd, out, up = body.breast_axes(side)
    dirs = (np.cos(theta)[:, None] * fwd
            + np.sin(theta)[:, None] * (np.cos(phi)[:, None] * out + np.sin(phi)[:, None] * up))
    inner = trace(body.breast_centre(side), dirs, CUP_OFFSET)
    i, j = np.meshgrid(np.arange(ns), np.arange(nt), indexing="ij")
    a = (i * (nt + 1) + j).ravel()
    quads = np.stack([a, a + nt + 1, a + nt + 2, a + 1], axis=1)
    if side < 0:
        quads = quads[:, ::-1]
    grid = inner.reshape(ns + 1, nt + 1, 3)
    corners = {"apex": grid[ns // 2, nt], "inner": grid[0, 0], "outer": grid[ns, 0]}
    weave = body.BREAST_RX * np.stack([u.ravel(), v.ravel()], axis=1)
    rim = np.vstack([grid[0], grid[ns], grid[:, 0], grid[:, nt]])
    to_rim = np.linalg.norm(inner[:, None, :] - rim[None, :, :], axis=2).min(axis=1)
    to_bottom = np.linalg.norm(inner[:, None, :] - grid[None, :, 0, :], axis=2).min(axis=1)
    height = CUP_THICKNESS + relief(s.ravel(), side, to_rim, to_bottom, weave)
    verts = inner + height[:, None] * body.grad(inner)
    trim = np.stack([np.clip(to_rim / TRIM_RANGE[0], 0, 1), np.clip(to_bottom / TRIM_RANGE[1], 0, 1),
                     np.zeros(len(verts))], axis=1)
    return verts, quads, corners, weave, trim, rim


def lay(path, rounds=4):
    """Pull a polyline taut over the body: points inside are pushed out, the rest stay where the line runs."""
    p = np.array(path, dtype=np.float64)
    offset = STRING_R * 1.05
    for _ in range(rounds):
        for _ in range(6):
            d = body.sdf(p) - offset
            p[1:-1] -= (np.minimum(d, 0.0)[:, None] * body.grad(p))[1:-1]
        p[1:-1] = (p[:-2] + 2 * p[1:-1] + p[2:]) / 4
    d = body.sdf(p) - offset
    p[1:-1] -= (np.minimum(d, 0.0)[:, None] * body.grad(p))[1:-1]
    return p


def line(a, b, n):
    return np.asarray(a) + (np.asarray(b) - np.asarray(a)) * np.linspace(0, 1, n)[:, None]


def strings(left, right):
    """Polylines of the ties (centre tie, then neck ties) and of the side bands, which end at the patch edge."""
    n_tie, n_neck, n_band = STRING_POINTS
    ties, bands = [lay(line(left["inner"], right["inner"], n_tie))], []
    for side, c in ((1, left), (-1, right)):
        top = body.Z_TOP - NECK_INSET
        ties.append(lay(line(c["apex"], (side * NECK_X, body.front(top) - NECK_INSET, top), n_neck)))
        a, _, yc = (float(v) for v in body.profile(c["outer"][2]))
        bands.append(lay(line(c["outer"], (side * a, yc, c["outer"][2]), n_band)))
    return ties, bands


def string_radii(paths, between=None):
    """Radius factor at each point of each path: thinner toward its cup corner; path between has one at each end."""
    tip, length = TAPER
    out = []
    for i, path in enumerate(paths):
        s = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
        from_cup = np.minimum(s, s[-1] - s) if i == between else s
        out.append(tip + (1.0 - tip) * body.smoothstep(0.0, length, from_cup))
    return out


def contact_shade(p, paths):
    """Darken skin near the binding and cords."""
    _, gap = body.nearest(p, np.vstack(paths))
    return 1.0 - CONTACT_SHADE * body.smoothstep(CONTACT_FADE[0] * STRING_R, CONTACT_FADE[1] * STRING_R, gap)
