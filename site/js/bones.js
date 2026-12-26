import { Vector3 } from "three";

const SIDES = 18, STEPS = 5, CORE = 0.88, MARROW = 0.94, EXPOSURE = 7.4;
// Rib dimensions in mm. Spine y, breadth, rise, lateral drop, front x and y, shaft half-height.
const RIBS = [
  [-112, 57, 5, 12, 14, -61, 4.5], [-99, 78, 4, 17, 26, -37, 4.9],
  [-84, 91, 6, 18, 35, -14, 5.2], [-68, 101, 7, 20, 42, 10, 5.7],
  [-50, 107, 7, 22, 45, 33, 6.0], [-31, 111, 5, 25, 43, 57, 6.3],
  [-12, 114, 3, 26, 47, 73, 6.5], [8, 115, 1, 28, 56, 88, 6.6],
  [28, 114, -1, 29, 68, 98, 6.4], [48, 111, -3, 31, 80, 108, 6.0],
  [69, 104, -5, 36, 0, 0, 5.7], [92, 85, -8, 35, 0, 0, 4.6],
];

// Opposite edges of each cross-section (x1, y1, x2, y2) and half-depth, in mm from the centre of the film.
const HEMIPELVIS = [
  [77, -119, 77, -119, 0], [64, -116, 95, -116, 5], [55, -110, 109, -110, 8], [47, -100, 119, -100, 9],
  [41, -89, 123, -89, 9], [40, -80, 125, -80, 8], [42, -69, 124, -69, 8], [42, -61, 125, -61, 9],
  [39, -50, 118, -50, 10], [37.5, -41, 110, -40, 12], [44, -34, 103, -30, 14], [49, -31, 102, -22, 15],
  [53, -29, 101, -14, 15], [54, -27, 102, -8, 15], [55, -23, 91, -11, 16], [56, -17, 79, -12, 16],
  [54, -8, 68, -8, 17], [51, 5, 62, 1, 16], [44, 16, 59, 15, 14], [32, 24, 54, 25, 13],
  [22, 27, 42, 32, 12], [12, 29, 29, 36, 11], [5, 29, 19, 40, 12], [2, 31, 17, 44, 12],
  [2, 42, 19, 49, 12], [4, 50, 23, 54, 11], [15, 58, 29, 60, 9], [25, 66, 36, 64, 9],
  [37, 75, 42, 64, 11], [50, 79, 47, 59, 14], [61, 73, 49, 52, 16], [66, 61, 49, 44, 17],
  [65, 46, 46, 37, 16], [64, 32, 43, 33, 14], [63, 22, 47, 29, 13], [61, 13, 52, 23, 10],
  [58, 6, 54, 15, 6], [56, 6, 56, 6, 0],
];
const FEMUR = [
  [65, -1, 65, -1, 0], [61, 8, 74, -8, 10], [62, 19, 87, -10, 18], [66, 26, 97, -5, 22],
  [75, 32, 104, 3, 21], [84, 34, 109, 13, 19], [91, 33, 114, 16, 16], [97, 36, 120, 14, 14],
  [101, 42, 126, 11, 14], [102, 49, 133, 12, 15], [101, 53, 138, 20, 17], [98, 59, 139, 32, 18],
  [97, 64, 137, 44, 17], [101, 69, 134, 54, 16], [103, 78, 131, 67, 15], [101, 95, 129, 91, 14],
  [96, 157, 122, 155, 14], [89, 223, 115, 221, 13], [87, 240, 113, 240, 13], [98, 258, 98, 258, 0],
];
const LUMBAR_TOP = -207, LUMBAR_STEP = 28, SACRAL_BASE = -80;

// Adding exit depth and subtracting entry depth integrates all crossings of a ray through a closed surface.
function expose(field, size, a, b, c, weight) {
  const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y;
  const det = bx * cy - by * cx;
  if (Math.abs(det) < 1e-8) return;
  const left = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x)));
  const right = Math.min(size, Math.ceil(Math.max(a.x, b.x, c.x)));
  const top = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y)));
  const bottom = Math.min(size, Math.ceil(Math.max(a.y, b.y, c.y)));
  const sign = Math.sign(det);
  // Count a ray on a shared edge only once.
  const ab = by ? by * sign < 0 : bx * sign > 0;
  const bc = cy !== by ? (cy - by) * sign < 0 : (cx - bx) * sign > 0;
  const ca = cy ? cy * sign > 0 : cx * sign < 0;
  const dz = b.z - a.z, ez = c.z - a.z;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const u = ((x - a.x) * cy - (y - a.y) * cx) / det;
      const v = ((y - a.y) * bx - (x - a.x) * by) / det;
      if ((ca ? u >= 0 : u > 0) && (ab ? v >= 0 : v > 0) && (bc ? u + v <= 1 : u + v < 1)) {
        field[y * size + x] += sign * weight * (a.z + u * dz + v * ez);
      }
    }
  }
}

function section(points, i, t) {
  const a = points[Math.max(0, i - 1)], b = points[i], c = points[i + 1], d = points[Math.min(i + 2, points.length - 1)];
  return b.map((v, k) => {
    const delta = c[k] - v, start = (c[k] - a[k]) / 2, end = (d[k] - v) / 2;
    return v + t * (start + t * (3 * delta - 2 * start - end + t * (start + end - 2 * delta)));
  });
}

// A section has a centre, two radii and an optional rise across its half-width. Zero radii close both ends.
function bone(field, size, scale, points, density, aligned = false) {
  const path = [];
  for (let i = 0; i < points.length - 1; i++) {
    for (let j = 0; j < STEPS; j++) path.push(section(points, i, j / STEPS));
  }
  path.push(points.at(-1));
  const axis = new Vector3(), narrow = new Vector3(), wide = new Vector3();
  let prev = Array.from({ length: SIDES }, () => new Vector3());
  let next = prev.map(() => new Vector3());
  for (const r of [1, CORE]) {
    const weight = r === 1 ? density : -density * MARROW;
    for (let i = 0; i < path.length; i++) {
      const [x, y, z, height, depth, rise] = path[i];
      axis.fromArray(path[Math.min(i + 1, path.length - 1)]).sub(wide.fromArray(path[Math.max(i - 1, 0)])).normalize();
      if (aligned) narrow.set(0, 0, 1);
      else narrow.set(-axis.z, 0, axis.x).normalize();
      if (rise === undefined) wide.crossVectors(narrow, axis).multiplyScalar(height);
      else wide.set(-height, -rise, 0);
      for (let j = 0; j < SIDES; j++) {
        const angle = j * 2 * Math.PI / SIDES;
        const v = next[j].set(x, y, z);
        v.addScaledVector(wide, r * Math.cos(angle)).addScaledVector(narrow, r * depth * Math.sin(angle));
        v.x = size / 2 - 0.5 + scale * v.x;
        v.y = size / 2 - 0.5 + scale * v.y;
      }
      if (i) {
        for (let j = 0; j < SIDES; j++) {
          const k = (j + 1) % SIDES;
          expose(field, size, prev[j], prev[k], next[k], weight);
          expose(field, size, prev[j], next[k], next[j], weight);
        }
      }
      [prev, next] = [next, prev];
    }
  }
}

function rib([y, x, arch, drop, end, low, h], side) {
  const tilt = 1.4 * Math.sin(0.135 * y + side);
  const crown = y - arch + tilt;
  const lateral = y + drop;
  const points = [
    [7, y + 2, -63, 0, 0], [11, y, -67, 3.7, 2.5], [17, y - arch * 0.31, -72, 3.1, 2.2],
    [x * 0.40, crown + 0.9, -76, h * 0.79, 3.6],
    [x * 0.64, crown + 1.2 + (lateral - crown) * 0.07, -67, h, 3.7],
    [x * 0.87, crown + (lateral - crown) * 0.39, -46, h * 1.04, 2.75],
  ];
  if (!end) return points.concat([[x * 0.98, lateral - 3, -20, 2.3, 1.7], [x, lateral, -12, 0, 0]]);
  return points.concat([
    [x * 0.97, lateral * 0.77 + crown * 0.23, -23, h * 0.89, 2.1],
    [x, lateral + 1, 0, h * 0.75, 1.5], [x * 0.93, lateral + (low - lateral) * 0.3, 34, h * 0.72, 1.6],
    [end + (x - end) * 0.41, low - (low - lateral) * 0.45, 61, h * 0.79, 1.73],
    [end + 7, low - 9 + tilt, 72, h * 0.86, 0.98], [end, low + tilt, 79, 0, 0],
  ]);
}

function pelvis(field, size, scale) {
  function add(points, density, side = 1) {
    const path = points.map(([x, y, width, depth, rise]) => {
      const p = [x * side + Math.sin(y * 0.034), y + side * x * 0.018, 0, width, depth];
      if (rise !== undefined) p.push(side * rise);
      return p;
    });
    bone(field, size, scale, path, density, true);
  }
  // The section angle follows the two contours as the bone turns around a joint.
  function loft(rows, density, side) {
    const path = rows.map(([x1, y1, x2, y2, depth]) =>
      [(x1 + x2) / 2, (y1 + y2) / 2, (x2 - x1) / 2, depth, (y2 - y1) / 2]);
    add(path, density, side);
  }

  for (let y = LUMBAR_TOP; y < SACRAL_BASE; y += LUMBAR_STEP) {
    for (const s of [-1, 1]) {
      add([[4, y, 0, 0], [13, y, 6, 7], [26, y - 2, 3, 4], [38, y - 5, 0, 0]], 0.86, s);
    }
    add([[-23, y, 0, 0], [-19, y, 11, 10], [0, y + 1, 10, 15], [19, y, 11, 10], [23, y, 0, 0]], 0.72);
    add([[0, y - 9, 0, 0], [0, y - 4, 4, 4], [0, y + 8, 5, 6], [0, y + 14, 0, 0]], 0.87);
  }
  add([[0, -84, 0, 0], [0, -81, 34, 11], [0, -76, 39, 15], [0, -70, 41, 16],
       [0, -60, 42, 16], [0, -48, 37, 13], [0, -40, 36, 12], [0, -34, 29, 10],
       [0, -23, 21, 9], [0, -12, 15, 7], [0, -4, 8, 4], [0, 0, 0, 0]], 0.54);
  add([[0, -83, 0, 0], [0, -77, 21, 9], [0, -69, 20, 8], [0, -60, 13, 5], [0, -44, 0, 0]], 0.48);
  add([[0, -9, 0, 0], [0, -4, 6, 4], [0, 4, 4, 3], [1, 12, 2, 2], [1, 15, 0, 0]], 0.84);

  for (const s of [-1, 1]) {
    const pair = (points, density) => add(points, density, s);
    // Arcuate ridges above the four pairs of sacral openings.
    for (let j = 0; j < 4; j++) {
      const y = -62 + j * 13, x = 21 - j * 3;
      pair([[3, y + 1, 0, 0], [x - 6, y - 3, 1.3, 5], [x + 2, y - 2, 1.3, 5], [x + 14, y + 6, 0, 0]], 0.71);
      pair([[x - 5, y + 3, 0, 0], [x, y + 3, 4, 7 - j], [x + 5, y + 4, 0, 0]], -0.39);
    }

    loft(HEMIPELVIS, 0.75, s);
    pair([[44, -92, 0, 0], [56, -110, 2, 4], [76, -118, 2, 5], [99, -114, 2, 5],
          [119, -99, 2, 4], [124, -84, 1.5, 3], [123, -70, 0, 0]], 0.72);
    pair([[43, -95, 0, 0], [43, -79, 2, 6], [47, -63, 3, 7], [41, -47, 2, 6], [41, -37, 0, 0]], 0.62);
    pair([[60, -106, 0, 0], [54, -76, 7, 5], [61, -53, 12, 6], [74, -34, 10, 5], [82, -18, 0, 0]], 0.26);
    pair([[35, -46, 0, 0], [52, -34, 2, 4], [61, -17, 2, 6], [59, 2, 1.5, 5], [47, 19, 0, 0]], 0.84);
    // The roof follows the femoral head with a narrow joint space.
    pair([[56, 12, 0, 0], [59, 0, 1.6, 6], [67, -10, 2, 8], [79, -15, 2, 10],
          [90, -14, 2, 10], [98, -11, 1.7, 8], [103, -7, 0, 0]], 0.97);
    pair([[89, -16, 0, 0], [98, -8, 2, 4], [98, 7, 2, 5], [84, 25, 1.5, 4], [66, 32, 0, 0]], 0.64);

    loft(FEMUR, 0.82, s);
    pair([[76, -4, 0, 0], [88, 14, 4, 4], [98, 34, 3, 6], [104, 53, 2, 7], [105, 76, 2, 7],
          [101, 117, 1.6, 5], [96, 168, 0, 0]], 0.8);
    pair([[130, 24, 0, 0], [124, 35, 5, 4], [112, 46, 4, 5], [102, 60, 0, 0]], 0.57);
  }
}

export function projectBones(ctx, span, rear = false) {
  const size = ctx.canvas.width, field = new Float32Array(size * size);
  if (rear) pelvis(field, size, size / span);
  else thorax(field, size, span);
  exposeFilm(ctx, size, field);
}

function thorax(field, size, span) {
  for (const side of [-1, 1]) {
    function add(points, density) {
      for (const point of points) {
        point[1] += side * point[0] * 0.021 + 0.58 * Math.sin(point[0] * 0.13 + side * point[1] * 0.04);
        point[0] = side * point[0] + 2.1 * Math.sin(point[1] * 0.024);
      }
      bone(field, size, size / span, points, density);
    }
    for (const dims of RIBS) {
      const [y] = dims;
      add(rib(dims, side), 1);
      const rise = Math.sin(y * 0.16 + side) * 1.3;
      add([[0, y + 8, -87, 0, 0], [6, y + 4 + rise, -83, 4.8, 4.3],
           [14, y - 1 + rise, -81, 2, 3.1], [19, y - 1 + rise, -80, 3.5, 3.1], [23, y + rise, -78, 0, 0]], 0.67);
    }
    add([
      [8, -65, 68, 0, 0], [12, -65, 71, 6.3, 5.0], [18, -68, 75, 6.0, 5.2],
      [26, -71, 77, 4.6, 4.6], [49, -76, 73, 3.7, 4.4], [71, -79, 63, 3.3, 4.3],
      [93, -86, 46, 3.8, 4.1], [105, -89, 37, 4.1, 4.6], [118, -87, 26, 5.5, 4.1],
      [128, -88, 22, 3.9, 4], [131, -87, 20, 0, 0],
    ], 2.07);
    add([[106, -105, -29, 0, 0], [99, -79, -55, 2.4, 2], [87, -50, -61, 2.1, 2.4],
         [96, -27, -56, 1.6, 1.8], [110, 1, -44, 1.5, 1.2], [119, 12, -40, 0, 0]], 1.03);
    add([[99, -80, -58, 0, 0], [109, -73, -51, 3.9, 3.0], [123, -78, -31, 2.5, 2.9],
         [131, -80, -21, 4.4, 3.5], [138, -82, -12, 0, 0]], 0.75);
  }
  for (let j = 0; j < RIBS.length; j++) {
    const y = RIBS[j][0] + 1, w = 9 + j * 0.4, h = 5.7 + j * 0.46;
    const shift = 2.1 * Math.sin(y * 0.024);
    bone(field, size, size / span, [
      [shift - w - 2, y + h, -56, 0, 0], [shift - w, y + h, -57, h, 6.1],
      [shift, y + h + 0.4, -56, h * 0.93, 8], [shift + w, y + h + Math.sin(j), -57, h, 6],
      [shift + w + 2, y + h, -56, 0, 0],
    ], 0.64);
    bone(field, size, size / span, [
      [shift, y + h * 1.9, -98, 0, 0], [shift + 0.8, y + h * 1.4, -92, 2.9, 2.2],
      [shift, y + h * 0.73, -83, 4.7, 3.5], [shift, y + 1, -75, 0, 0],
    ], 0.73);
  }
}

function exposeFilm(ctx, size, field) {
  const image = document.createElement("canvas");
  image.width = image.height = size;
  const layer = image.getContext("2d"), pixels = layer.createImageData(size, size);
  for (let i = 0; i < field.length; i++) {
    pixels.data[4 * i + 1] = 255 * (1 - Math.exp(-Math.max(0, field[i]) / EXPOSURE));
    pixels.data[4 * i + 3] = 255;
  }
  layer.putImageData(pixels, 0, 0);
  ctx.save();
  ctx.resetTransform();
  ctx.globalCompositeOperation = "lighter";
  ctx.drawImage(image, 0, 0);
  ctx.restore();
}
