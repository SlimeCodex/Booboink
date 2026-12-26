// The stage: renderer, lights, and a camera that frames the figure and zooms.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

export const CHRISTMAS = true;
const TARGET = new THREE.Vector3(0, 0.012, 0.09), CAMERA_RAISE = 0.02, FOV = 18;
const FRONT = { width: 0.35, height: 0.25, fade: 0.143, centre: 0.012 };
const REAR = { width: 0.402, height: 0.304, fade: 0.19, centre: -0.003 };
export const FADE_W = 0.315;
export let FADE_H = FRONT.fade;
let fit = FRONT;
const ZOOM_MAX = 3, ZOOM_EASE = 10;
const SENSOR_WIDTH = 320;
const KEY = { color: CHRISTMAS ? 0xffead8 : 0xfff2ea, intensity: 3.0, from: [-1.3, 1.15, 0.98] };
const FILL = { color: 0xdee8ff, intensity: 0.38, from: [0.9, 0.28, 1.0] };
const RIM = { color: CHRISTMAS ? 0xffd5ae : 0xffded7, intensity: 2.05, from: [1.15, 0.5, -1.05] };
const AMBIENT = { sky: 0xfff4ec, ground: 0xb4767c, intensity: 0.46 };
const SHADOW = { size: 1024, bias: -0.0004, normalBias: 0.0017, intensity: 0.67, radius: 4 };
// How finely and how fully the scene is drawn, best first. A device that cannot keep up moves down the list.
const QUALITY = [
  { pixelRatio: 1.5, shadows: true },
  { pixelRatio: 1, shadows: true },
  { pixelRatio: 1, shadows: false },
  { pixelRatio: 0.75, shadows: false },
];
export const LOWEST_QUALITY = QUALITY.length - 1;
const params = new URLSearchParams(location.search);
// ?lite is where a device that cannot keep up ends: the lowest level, and no edge smoothing, which halved the
// frame time of a 2018 iPad and can only be chosen when the renderer is made. The page reloads itself into it
// (hud.js). ?quality=2 holds one level: for a look at it, and for screenshots on virtual time, where frames come
// slowly.
export const LITE = params.has("lite");
const asked = LITE ? LOWEST_QUALITY : params.get("quality");
export const qualityPinned = asked !== null;
export let quality = qualityPinned ? THREE.MathUtils.clamp(Math.round(Number(asked)) || 0, 0, LOWEST_QUALITY) : 0;

// ?off=cloth skips the rear cloth simulation. Other switches isolate the rendering cost:
// ?off=aa,env,fade,shader,sheen,snow
// edge smoothing, the reflected room, the edge fade, skin and cloth detail, sheen and snow.
export const OFF = new Set((params.get("off") ?? "").split(",").filter(Boolean));

export const renderer = new THREE.WebGLRenderer({ antialias: !LITE && !OFF.has("aa"), alpha: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.prepend(renderer.domElement);

export const scene = new THREE.Scene();
if (!OFF.has("env")) {
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
}
scene.environmentIntensity = 0.24;
export const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 10);

function light({ color, intensity, from }) {
  const lamp = new THREE.DirectionalLight(color, intensity);
  lamp.position.set(...from).add(TARGET);
  lamp.target.position.copy(TARGET);
  scene.add(lamp, lamp.target);
  return lamp;
}
const key = light(KEY);
key.shadow.mapSize.set(SHADOW.size, SHADOW.size);
Object.assign(key.shadow, { bias: SHADOW.bias, normalBias: SHADOW.normalBias, intensity: SHADOW.intensity,
                            radius: SHADOW.radius });
Object.assign(key.shadow.camera, { left: -0.25, right: 0.25, top: 0.25, bottom: -0.25, near: 0.5, far: 3 });
light(FILL);
light(RIM);
scene.add(new THREE.HemisphereLight(AMBIENT.sky, AMBIENT.ground, AMBIENT.intensity));

let thermal = false;
function applyQuality() {
  const sample = thermal ? SENSOR_WIDTH / Math.min(innerWidth, innerHeight * fit.width / fit.height) : Infinity;
  const ratio = Math.min(devicePixelRatio, QUALITY[quality].pixelRatio, sample);
  renderer.setDrawingBufferSize(innerWidth, innerHeight, ratio);
  key.castShadow = QUALITY[quality].shadows;
}

export function thermalCamera(enabled) {
  if (thermal === enabled) return;
  thermal = enabled;
  resize();
}

// Moves one level down the list, or straight to the bottom. Reports false when there is nowhere to go.
export function lowerQuality(toLowest) {
  if (qualityPinned || quality === LOWEST_QUALITY) return false;
  quality = toLowest ? LOWEST_QUALITY : quality + 1;
  applyQuality();
  frame();
  return true;
}

export let metresPerPixel = 0.001;
export const view = { centre: TARGET, half: new THREE.Vector2() };
// Where the figure fades out toward the edges, for the shaders in look.js: the centre and the two radii of an
// ellipse, in pixels of the canvas.
export const fade = { value: new THREE.Vector4() };
let zoom = 1, zoomGoal = 1;

// The camera stays put and the lens narrows to zoom, so the perspective does not distort up close.
function frame() {
  const h = innerHeight, wide = Math.tan(THREE.MathUtils.degToRad(FOV / 2)), t = wide / zoom;
  camera.aspect = innerWidth / h;
  const d = Math.max(fit.height / 2 / wide, fit.width / 2 / (wide * camera.aspect));
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(t));
  camera.position.set(TARGET.x, TARGET.y + CAMERA_RAISE, TARGET.z + d);
  camera.lookAt(TARGET);
  camera.updateProjectionMatrix();
  view.half.set(d * wide * camera.aspect, d * wide);
  metresPerPixel = 2 * d * t / h;
  const reach = renderer.getPixelRatio() / metresPerPixel;
  fade.value.set(innerWidth * renderer.getPixelRatio() / 2, h * renderer.getPixelRatio() / 2, FADE_W * reach,
                 FADE_H * reach);
}

function resize() {
  applyQuality();
  frame();
}
addEventListener("resize", resize);
resize();

export function frameModel(rear) {
  fit = rear ? REAR : FRONT;
  TARGET.y = fit.centre;
  FADE_H = fit.fade;
  resize();
}

export function zoomBy(factor) {
  zoomGoal = THREE.MathUtils.clamp(zoomGoal * factor, 1, ZOOM_MAX);
}

export function easeZoom(dt) {
  if (Math.abs(zoomGoal - zoom) <= 1e-4) return;
  zoom += (zoomGoal - zoom) * Math.min(1, dt * ZOOM_EASE);
  frame();
}
