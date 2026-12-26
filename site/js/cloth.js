import * as THREE from "three";
import { drive, springs } from "./physics.js";
import { OFF } from "./stage.js";

export const BELL_TAIL = 4, KNOT_SECTIONS = 4;
const STEP_HZ = 180, DRAG = 7, CONTACT_DRAG = 11, GRAVITY = 9.81;
const SWEEP = 0.6, MAX_ACCEL = 18, PASSES = 5, BEND = 0.16, SWING_LIMIT = 0.32;
const BELL_DRAG = 10, BELL_LIMIT = 0.16;
const COLS = 20, ROWS = 8, PITCH = COLS + 1;
const TENSION = 5400, GRIP = 2600, DAMPING = 64, SLIP = 0.010;
const CORD_LENGTH = 0.075, CLEARANCE = 0.12;
const FOLDS = [[0.48, 0.0023], [0.77, 0.0019]], FOLD_LENGTH = 0.079, SHORTENING = 0.34;
const SLEEP_SECONDS = 1.2, STILL_SPEED = 0.002, STILL_PULL = 0.04;
const { smoothstep } = THREE.MathUtils;
const cache = new WeakMap();
const delta = new THREE.Vector3(), force = new THREE.Vector3(), tangent = new THREE.Vector3();
const rotation = new THREE.Quaternion();
let outfit, lastGeometry, still = 0;

function fabric(mesh) {
  const { geometry } = mesh, { position, normal, uv1 } = geometry.attributes;
  position.setUsage(THREE.DynamicDrawUsage);
  normal.setUsage(THREE.DynamicDrawUsage);
  const base = position.clone(), normals = normal.clone();
  function upload() {
    position.needsUpdate = normal.needsUpdate = true;
    // Mesh view expands shared vertices to individual triangle corners.
    const visible = mesh.geometry;
    if (visible.index) return;
    for (const attr of ["position", "normal"]) {
      const target = visible.attributes[attr], source = geometry.attributes[attr];
      for (let i = 0; i < target.count; i++) target.copyAt(i, source, geometry.index.array[i]);
      target.needsUpdate = true;
    }
  }
  return { mesh, geometry, position, normal, uv1, base, normals, upload };
}

function cords(bands, body) {
  const ends = new Map();
  const { base, normals, position, normal, uv1, upload } = bands;
  for (let i = 0; i < base.count; i++) {
    const id = uv1.getX(i);
    if (!id) continue;
    if (!ends.has(id)) ends.set(id, new Map());
    const rings = ends.get(id), t = uv1.getY(i);
    if (!rings.has(t)) rings.set(t, { t, ids: [] });
    rings.get(t).ids.push(i);
  }
  const skin = body.geometry.attributes;
  const strands = [];
  for (const [id, rings] of ends) {
    const nodes = [...rings.values()].sort((a, b) => a.t - b.t);
    let length = 0;
    for (const [i, node] of nodes.entries()) {
      // The seam duplicates a vertex, so use the bounds to find the centre of the ring.
      const bounds = new THREE.Box3();
      for (const j of node.ids) bounds.expandByPoint(delta.fromBufferAttribute(base, j));
      const rest = bounds.getCenter(new THREE.Vector3());
      const out = new THREE.Vector3();
      let closest = Infinity;
      for (let j = 0; j < skin.position.count; j++) {
        const d = delta.fromBufferAttribute(skin.position, j).distanceToSquared(rest);
        if (d < closest) {
          out.fromBufferAttribute(skin.normal, j);
          closest = d;
        }
      }
      const span = i ? rest.distanceTo(nodes[i - 1].rest) : 0;
      length += span;
      Object.assign(node, { rest, out, span, p: rest.clone(), last: rest.clone() });
    }
    const pendant = id === BELL_TAIL;
    const knot = pendant ? nodes.length - KNOT_SECTIONS - 4 : nodes.length;
    strands.push({ nodes, knot, length, side: nodes[0].rest.x > 0 ? 0 : 1,
      damping: pendant ? BELL_DRAG : DRAG, limit: pendant ? BELL_LIMIT : SWING_LIMIT });
  }

  function step({ nodes, length, side, damping, limit }, h) {
    const hip = springs[side];
    force.copy(drive).multiplyScalar(SWEEP).addScaledVector(hip.v, CONTACT_DRAG * (length / CORD_LENGTH) ** 2)
      .clampLength(0, MAX_ACCEL);
    const drag = Math.exp(-h * damping), stiffness = GRAVITY / length;
    for (let i = 1; i < nodes.length; i++) {
      const { p, rest, last, t } = nodes[i];
      delta.subVectors(p, last).multiplyScalar(drag);
      last.copy(p);
      // The exported hanging shape already includes the static pull of gravity.
      delta.addScaledVector(force, h * h * t);
      p.lerp(rest, stiffness * h * h).add(delta);
    }
    for (let pass = 0; pass < PASSES; pass++) {
      for (let i = nodes.length - 1; i > 0; i--) {
        const { p, rest, span } = nodes[i], prev = nodes[i - 1];
        delta.subVectors(p, prev.p);
        const scale = 1 - span / Math.max(delta.length(), 1e-8);
        p.addScaledVector(delta, i === 1 ? -scale : -0.5 * scale);
        if (i > 1) prev.p.addScaledVector(delta, 0.5 * scale);
        if (i + 1 < nodes.length) {
          const next = nodes[i + 1];
          delta.subVectors(prev.p, prev.rest).add(next.p).sub(next.rest).multiplyScalar(0.5);
          p.lerp(delta.add(rest), BEND);
        }
      }
      for (const { p, rest, t, out } of nodes) {
        delta.subVectors(p, rest).clampLength(0, limit * length * t);
        delta.addScaledVector(out, -Math.min(0, delta.dot(out)));
        p.copy(rest).add(delta);
      }
    }
    // Keep each link at its cut length even on frames with a large impulse.
    for (let i = 1; i < nodes.length; i++) {
      const { p, span, out, rest } = nodes[i], prev = nodes[i - 1].p;
      delta.subVectors(p, prev).setLength(span);
      const contact = Math.min(span, tangent.subVectors(rest, prev).dot(out));
      if (delta.dot(out) < contact) {
        delta.projectOnPlane(out).setLength(Math.sqrt(Math.max(0, span * span - contact * contact)));
        delta.addScaledVector(out, contact);
      }
      p.copy(prev).add(delta);
    }
  }

  function draw({ nodes, knot }) {
    for (const [i, node] of nodes.entries()) {
      if (i === 0) continue;
      // The cord inside the brass ring and the stopper rotate as one piece.
      const a = nodes[Math.min(i, knot) - 1], b = i >= knot ? nodes.at(-1) : nodes[i + 1] ?? node;
      const origin = i >= knot ? a : node;
      rotation.setFromUnitVectors(tangent.subVectors(b.rest, a.rest).normalize(), delta.subVectors(b.p, a.p).normalize());
      for (const j of node.ids) {
        delta.fromBufferAttribute(base, j).sub(origin.rest).applyQuaternion(rotation).add(origin.p);
        position.setXYZ(j, delta.x, delta.y, delta.z);
        delta.fromBufferAttribute(normals, j).applyQuaternion(rotation);
        normal.setXYZ(j, delta.x, delta.y, delta.z);
      }
    }
  }

  return (dt) => {
    const count = Math.ceil(dt * STEP_HZ);
    for (const strand of strands) {
      if (!dt) for (const node of strand.nodes) {
        node.p.copy(node.rest);
        node.last.copy(node.rest);
      }
      for (let k = 0; k < count; k++) step(strand, dt / count);
      draw(strand);
    }
    upload();
  };
}

function gathers({ base, geometry }) {
  const folds = new Float32Array(base.count * 3), { color } = geometry.attributes;
  const corner = new THREE.Vector3();
  for (let i = 0; i < base.count; i++) {
    if (base.getX(i) > corner.x) corner.fromBufferAttribute(base, i);
  }
  for (let i = 0; i < base.count; i++) {
    const x = base.getX(i), y = base.getY(i);
    const run = corner.x - Math.abs(x), width = 0.002 + 0.045 * run;
    const mask = smoothstep(color.getX(i), 0.12, 0.44) * Math.exp(-((run / FOLD_LENGTH) ** 2));
    for (const [slope, height] of FOLDS) {
      const t = (y - corner.y + run * slope) / width;
      const lift = height * mask * Math.exp(-t * t);
      const tilt = 2 * t * lift / width;
      folds[3 * i] += lift;
      folds[3 * i + 1] -= Math.sign(x) * slope * tilt;
      folds[3 * i + 2] += tilt;
    }
  }
  return folds;
}

function panel(piece) {
  const { mesh, geometry, base, position, normal, normals, uv1, upload } = piece;
  const folds = gathers(piece);
  // Sample the original binding even while the mesh viewer draws split triangles.
  const sampler = new THREE.SkinnedMesh(geometry, mesh.material);
  sampler.bind(mesh.skeleton, mesh.bindMatrix);
  const nodes = Array.from({ length: PITCH * (ROWS + 1) }, () => ({
    distance: Infinity, rest: new THREE.Vector3(), goal: new THREE.Vector3(), motion: new THREE.Vector3(),
    rate: new THREE.Vector3(), slide: new THREE.Vector3(), smooth: new THREE.Vector3(), fold: 0, near: [],
  }));
  const cells = new Uint16Array(base.count), mixes = new Float32Array(base.count * 2);
  for (let i = 0; i < base.count; i++) {
    const u = COLS * uv1.getX(i), v = ROWS * uv1.getY(i);
    const a = Math.round(u), b = Math.round(v), node = nodes[a + PITCH * b];
    const distance = (u - a) ** 2 + (v - b) ** 2;
    if (distance < node.distance || (distance === node.distance && base.getZ(i) > node.rest.z)) {
      node.rest.fromBufferAttribute(base, i);
      node.index = i;
      node.distance = distance;
    }
    const x = Math.min(COLS - 1, Math.floor(u)), y = Math.min(ROWS - 1, Math.floor(v));
    cells[i] = x + PITCH * y;
    mixes[2 * i] = u - x;
    mixes[2 * i + 1] = v - y;
  }
  for (const [i, node] of nodes.entries()) {
    const x = i % PITCH, y = Math.floor(i / PITCH);
    if (x > 0) node.near.push(nodes[i - 1]);
    if (x < COLS) node.near.push(nodes[i + 1]);
    if (y > 0) node.near.push(nodes[i - PITCH]);
    if (y < ROWS) node.near.push(nodes[i + PITCH]);
    node.free = smoothstep(node.rest.y, -0.088, -0.043) * (1 - smoothstep(node.rest.y, 0.012, 0.043));
  }

  function step(h) {
    for (const { motion, goal, near, rate, free } of nodes) {
      if (!free) continue;
      // Tension smooths changes in shape while retaining the drape at rest.
      force.subVectors(goal, motion).multiplyScalar(GRIP);
      for (const adjacent of near) force.addScaledVector(delta.subVectors(adjacent.motion, motion), TENSION);
      rate.addScaledVector(force, h).multiplyScalar(1 / (1 + h * DAMPING));
    }
    for (const node of nodes) {
      const { motion, goal, rate, free } = node;
      motion.addScaledVector(rate, h);
      delta.subVectors(motion, goal).clampLength(0, SLIP * free);
      motion.copy(goal).add(delta);
    }
  }

  return (dt) => {
    mesh.skeleton.bones[0].updateWorldMatrix(true, true);
    for (const node of nodes) {
      const { index, goal, rest } = node;
      sampler.applyBoneTransform(index, goal.copy(rest)).sub(rest);
      if (!dt) {
        node.motion.copy(goal);
        node.rate.set(0, 0, 0);
      }
    }
    const count = Math.ceil(dt * STEP_HZ);
    for (let k = 0; k < count; k++) step(dt / count);
    for (const [i, node] of nodes.entries()) {
      const x = i % PITCH, y = Math.floor(i / PITCH);
      const a = nodes[x ? i - 1 : i], b = nodes[x < COLS ? i + 1 : i];
      const c = nodes[y ? i - PITCH : i], d = nodes[y < ROWS ? i + PITCH : i];
      tangent.subVectors(b.rest, a.rest).add(b.goal).sub(a.goal);
      delta.subVectors(d.rest, c.rest).add(d.goal).sub(c.goal);
      force.crossVectors(tangent, delta).normalize();
      node.slide.subVectors(node.motion, node.goal).projectOnPlane(force).multiplyScalar(node.free);
      // The material gathers from the ties only where the panel shortens.
      delta.subVectors(d.rest, c.rest).add(d.motion).sub(c.motion);
      node.fold = smoothstep(1 - delta.length() / d.rest.distanceTo(c.rest), 0, SHORTENING);
    }
    for (const { slide, near, smooth, free } of nodes) {
      smooth.copy(slide).multiplyScalar(2);
      for (const node of near) smooth.add(node.slide);
      smooth.multiplyScalar(free / (2 + near.length));
    }
    for (let i = 0; i < base.count; i++) {
      const j = cells[i], u = mixes[2 * i], v = mixes[2 * i + 1];
      delta.lerpVectors(nodes[j].smooth, nodes[j + 1].smooth, u);
      tangent.lerpVectors(nodes[j + PITCH].smooth, nodes[j + PITCH + 1].smooth, u);
      delta.lerp(tangent, v);
      const top = j + PITCH;
      const fold = (1 - v) * ((1 - u) * nodes[j].fold + u * nodes[j + 1].fold)
                 + v * ((1 - u) * nodes[top].fold + u * nodes[top + 1].fold);
      delta.z += CLEARANCE * delta.length() + fold * folds[3 * i];
      position.setXYZ(i, base.getX(i) + delta.x, base.getY(i) + delta.y, base.getZ(i) + delta.z);
      normal.setXYZ(i, normals.getX(i) + fold * folds[3 * i + 1],
                       normals.getY(i) + fold * folds[3 * i + 2], normals.getZ(i));
    }
    upload();
  };
}

export function fitCloth(model) {
  outfit = null;
  if (!model || OFF.has("cloth")) return;
  if (!cache.has(model)) {
    const ties = model.getObjectByName("bands"), bottoms = model.getObjectByName("bottoms");
    if (!ties.geometry.attributes.uv1 || !bottoms.geometry.attributes.uv1) return;
    cache.set(model, { ties, cords: cords(fabric(ties), model.getObjectByName("body")), panel: panel(fabric(bottoms)) });
  }
  outfit = cache.get(model);
  advanceCloth(0);
}

export function advanceCloth(dt) {
  if (!outfit) return;
  const geometry = outfit.ties.geometry;
  if (!dt || drive.lengthSq() > STILL_PULL ** 2 || springs.some(s => s.v.lengthSq() > STILL_SPEED ** 2)) {
    still = 0;
  } else if (still >= SLEEP_SECONDS && lastGeometry === geometry) {
    return;
  } else {
    still += dt;
    if (still >= SLEEP_SECONDS) dt = 0;
  }
  lastGeometry = geometry;
  outfit.cords(dt);
  outfit.panel(dt);
}
