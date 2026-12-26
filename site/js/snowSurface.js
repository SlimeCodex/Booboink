import * as THREE from "three";
import { surface } from "./look.js";
import { springs } from "./physics.js";

const SAMPLE = 0.0075, TILE = 0.012, REACH = 0.24, BACK = 0.048, EPSILON = 0.00016;
const SIDE = Math.ceil(2 * REACH / TILE);
const tile = x => Math.floor((x + REACH) / TILE);
const vertices = [], faces = [], bins = Array.from({ length: SIDE * SIDE }, () => []);
const counts = new Uint16Array(bins.length), pose = [], patches = new Map();
const ab = new THREE.Vector3(), ac = new THREE.Vector3();
const first = new THREE.Vector3(), second = new THREE.Vector3(), third = new THREE.Vector3();
const uv = new THREE.Vector2();

// Keep one real rigged vertex per small cube and collapse the triangles between them.
function sample(mesh) {
  const { position } = mesh.geometry.attributes, index = mesh.geometry.index.array;
  const cells = new Map(), corners = [], lift = surface(mesh).lift;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    if (z < BACK) continue;
    const key = Math.round(x / SAMPLE) + 128 * (Math.round(y / SAMPLE) + 128 * Math.round(z / SAMPLE));
    if (!cells.has(key)) {
      const p = new THREE.Vector3();
      cells.set(key, p);
      vertices.push({ mesh, i, p, lift });
      patches.set(p, { mesh, lift, triangles: [] });
    }
    corners[i] = cells.get(key);
  }
  for (let i = 0; i < index.length; i += 3) {
    const a = corners[index[i]], b = corners[index[i + 1]], c = corners[index[i + 2]];
    if (!a || !b || !c) continue;
    patches.get(a).triangles.push(i);
    if (b !== a) patches.get(b).triangles.push(i);
    if (c !== a && c !== b) patches.get(c).triangles.push(i);
    if (a !== b && a !== c && b !== c) faces.push({ a, b, c, normal: new THREE.Vector3() });
  }
}

export function makeSurface(model, rear) {
  vertices.length = faces.length = pose.length = 0;
  patches.clear();
  for (const bin of bins) bin.length = 0;
  counts.fill(0);
  const parts = rear ? ["body", "bottoms"] : ["body", "cup_left", "cup_right"];
  for (const name of parts) sample(model.getObjectByName(name));
  for (const { x, y } of springs) {
    for (const delta of [x, y]) pose.push({ delta, last: new THREE.Vector3(Infinity, 0, 0) });
  }
}

// Ignore sensor noise smaller than a fraction of a pixel since the last update.
export function poseSurface() {
  if (!pose.some(({ delta, last }) => delta.distanceToSquared(last) > EPSILON * EPSILON)) return;
  for (const { delta, last } of pose) last.copy(delta);
  for (const { mesh, i, p, lift } of vertices) {
    mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
    p.z += lift;
  }
  counts.fill(0);
  for (const face of faces) {
    const { a, b, c, normal } = face;
    normal.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a));
    if (normal.z <= 0) continue;
    normal.normalize();
    const left = tile(Math.min(a.x, b.x, c.x)), right = tile(Math.max(a.x, b.x, c.x));
    const low = tile(Math.min(a.y, b.y, c.y)), high = tile(Math.max(a.y, b.y, c.y));
    for (let row = low; row <= high; row++) {
      for (let col = left; col <= right; col++) {
        const index = row * SIDE + col;
        bins[index][counts[index]++] = face;
      }
    }
  }
}

function depth(p, a, b, c) {
  ab.subVectors(b, a);
  ac.subVectors(c, a);
  const area = ab.x * ac.y - ab.y * ac.x;
  if (area <= 0) return -Infinity;
  const u = ((p.x - a.x) * ac.y - (p.y - a.y) * ac.x) / area;
  if (u < 0 || u > 1) return -Infinity;
  const v = (ab.x * (p.y - a.y) - ab.y * (p.x - a.x)) / area;
  if (v < 0 || u + v > 1) return -Infinity;
  uv.set(u, v);
  return a.z + u * ab.z + v * ac.z;
}

function triangle(mesh, i) {
  const index = mesh.geometry.index.array;
  mesh.getVertexPosition(index[i], first).applyMatrix4(mesh.matrixWorld);
  mesh.getVertexPosition(index[i + 1], second).applyMatrix4(mesh.matrixWorld);
  mesh.getVertexPosition(index[i + 2], third).applyMatrix4(mesh.matrixWorld);
}

// The coarse mesh can sit inside a curve. Only a landing needs the original triangles.
export function settleOnMesh(f) {
  const { a, b, c } = f.face, { mesh, lift } = patches.get(a);
  let best = -1, front = -Infinity;
  for (const corner of [a, b, c]) {
    for (const i of patches.get(corner).triangles) {
      triangle(mesh, i);
      const z = depth(f.p, first, second, third);
      if (z <= front) continue;
      best = i;
      front = z;
      f.u = uv.x;
      f.v = uv.y;
    }
  }
  if (best < 0) return false;
  f.face = { mesh, lift, index: best, normal: new THREE.Vector3() };
  carry(f);
  return true;
}

export function carry(f) {
  const face = f.face;
  triangle(face.mesh, face.index);
  ab.subVectors(second, first);
  ac.subVectors(third, first);
  f.p.copy(first).addScaledVector(ab, f.u).addScaledVector(ac, f.v);
  face.normal.crossVectors(ab, ac).normalize();
}

export function contact(f) {
  const { x, y, z } = f.p, row = tile(y), col = tile(x);
  if (row < 0 || row >= SIDE || col < 0 || col >= SIDE) return false;
  let front = z;
  const index = row * SIDE + col;
  for (let i = 0; i < counts[index]; i++) {
    const face = bins[index][i];
    const candidate = depth(f.p, face.a, face.b, face.c);
    if (candidate <= front) continue;
    front = candidate;
    f.face = face;
  }
  f.p.z = front;
  return front > z;
}
