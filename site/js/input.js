// What moves the springs: the motion sensor (shake and tilt) and fingers dragging.
import * as THREE from "three";
import { drive, nudge, springs } from "./physics.js";
import { GRAVITY } from "./shared.js";
import { camera, metresPerPixel, view } from "./stage.js";

const SHAKE_GAIN = 1.5, TILT_GAIN = 0.35, GRAVITY_BLEND = 0.04;
const DRAG_GAIN = 6.0, DRAG_MEMORY_MS = 1000;
const SMACK_MOVE = 12, SMACK_MS = 300, SMACK_SPEED = 0.85, SMACK_INWARD = 0.65, SMACK_UP = 0.35;
// The grip entry of the figure on show (figures.js).
let grip = { reach: 0, top: Infinity };
// Android reports the reaction to gravity (+9.81 on the axis pointing up); iOS reports the opposite sign.
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent);

// Read by the debug readout.
export const sensor = { raw: 0, good: 0, permission: "not needed", felt: new THREE.Vector3() };

const felt = sensor.felt, gravity = new THREE.Vector3(), point = new THREE.Vector3();

// ?pull=x,y,z holds a constant acceleration, to check a pose where there is no sensor.
const pull = new URLSearchParams(location.search).get("pull");
if (pull) drive.fromArray(pull.split(",").map(Number));

addEventListener("devicemotion", (e) => {
  const g = e.accelerationIncludingGravity;
  sensor.raw++;
  if (!g || g.x === null) return;
  sensor.good++;
  const sign = IOS ? -1 : 1, a = THREE.MathUtils.degToRad(screen.orientation?.angle ?? 0);
  const c = Math.cos(a), sn = Math.sin(a), ax = g.x * sign, ay = g.y * sign;
  felt.set(ax * c - ay * sn, ax * sn + ay * c, g.z * sign);
  if (gravity.lengthSq() === 0) gravity.copy(felt);
  gravity.lerp(felt, GRAVITY_BLEND);
  drive.copy(gravity).sub(felt).multiplyScalar(SHAKE_GAIN);
  drive.x -= gravity.x * TILT_GAIN;
  drive.y -= (gravity.y - GRAVITY) * TILT_GAIN;
  drive.z -= gravity.z * TILT_GAIN;
});

// iOS only grants the motion sensor from a tap, and only on click, not on pointerdown.
addEventListener("click", (e) => {
  if (e.target.closest?.("a")) return;
  if (typeof DeviceMotionEvent !== "undefined" && DeviceMotionEvent.requestPermission) {
    DeviceMotionEvent.requestPermission().then(
      (answer) => { sensor.permission = answer; },
      (err) => { sensor.permission = "error " + err.message; });
  }
});

// Each finger holds the side it landed on, so two fingers move the two sides independently.
const held = new Map();
let draggedAt = -Infinity, sweep;

export function resetGrip(figureGrip) {
  held.clear();
  draggedAt = -Infinity;
  grip = figureGrip;
}

// What a loose thing on the figure feels, in metres per second squared: the sensor's own reading, or where there
// is none the drive with gravity down the screen.
export function pullOn(target) {
  if (sensor.good) return target.copy(felt).negate();
  return target.set(drive.x, drive.y - GRAVITY, drive.z);
}

export function onDrag(fn) {
  sweep = fn;
}

// Whether a finger moved a mass just now: a boink that follows is the finger's doing, not a shake's.
export function dragging() {
  return performance.now() - draggedAt < DRAG_MEMORY_MS;
}

function springAt(x, y) {
  if ((innerHeight / 2 - y) * metresPerPixel + view.centre.y >= grip.top) return null;
  let best = null, reach = grip.reach / metresPerPixel;
  for (const s of springs) {
    s.bone.getWorldPosition(point).project(camera);
    const d = Math.hypot((point.x * 0.5 + 0.5) * innerWidth - x, (0.5 - point.y * 0.5) * innerHeight - y);
    if (d < reach) [best, reach] = [s, d];
  }
  return best;
}

addEventListener("pointerdown", (e) => {
  if (e.target.closest?.("button, a, dialog")) return;
  held.set(e.pointerId, {
    spring: springAt(e.clientX, e.clientY),
    x: e.clientX,
    y: e.clientY,
    startX: e.clientX,
    startY: e.clientY,
    startTime: performance.now(),
  });
});
addEventListener("pointerup", (e) => {
  const finger = held.get(e.pointerId);
  held.delete(e.pointerId);
  if (!finger?.spring) return;
  const moved = Math.hypot(e.clientX - finger.startX, e.clientY - finger.startY);
  if (moved > SMACK_MOVE || performance.now() - finger.startTime > SMACK_MS) return;
  // A quick tap gives the side a crisp inward-and-upward smack.
  draggedAt = performance.now();
  const dir = finger.spring.centre.x >= 0 ? -1 : 1;
  const jitter = 0.85 + Math.random() * 0.3;
  const strength = SMACK_SPEED * jitter;
  nudge(finger.spring, dir * strength * SMACK_INWARD, strength * SMACK_UP);
});
addEventListener("pointercancel", (e) => held.delete(e.pointerId));
addEventListener("pointermove", (e) => {
  const finger = held.get(e.pointerId);
  if (!finger) return;
  if (finger.spring) {
    draggedAt = performance.now();
    const gain = metresPerPixel * DRAG_GAIN;
    nudge(finger.spring, (e.clientX - finger.x) * gain, (finger.y - e.clientY) * gain);
  }
  sweep?.(e.pointerId, finger.x, finger.y, e.clientX, e.clientY);
  finger.x = e.clientX;
  finger.y = e.clientY;
});
