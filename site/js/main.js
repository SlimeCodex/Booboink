// Entry: loads the model, dresses it, and runs the frame loop.
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { advanceCloth, fitCloth } from "./cloth.js";
import { addBoink, addButton, addJiggle } from "./counter.js";
import { countFrame, loadFailed, showLoading } from "./hud.js";
import { dragging, resetGrip } from "./input.js";
import { materialFor } from "./look.js";
import { advance, attach, onBoink, onJiggle } from "./physics.js";
import { CHRISTMAS, OFF, camera, easeZoom, frameModel, renderer, scene } from "./stage.js";
import { dress, ornaments, swingBell } from "./christmas.js";
import { fall, shakeSnow, startSnow } from "./snow.js";
import { playBoink, ringBell } from "./sound.js";

const MAX_FRAME_S = 0.05, HAPTIC_MS = 12;
// Cloudflare keeps a copy per address. ?v= is the start of the file's sha256: model/build.py prints it after a build.
const FRONT = "booboink.glb?v=b0fe1353", REAR = "booty.glb?v=331bdae2";
const turn = document.getElementById("turn"), models = new Map();
let modes, active, rear;

async function load(rear) {
  if (models.has(rear)) return models.get(rear);
  const { scene: model } = await new GLTFLoader().loadAsync(rear ? REAR : FRONT, (progress) =>
    showLoading(progress.total ? 0.95 * progress.loaded / progress.total : 0));
  model.traverse((ob) => {
    if (!ob.isMesh) return;
    ob.material = materialFor(ob);
    ob.castShadow = ob.receiveShadow = true;
    ob.frustumCulled = false;
  });
  models.set(rear, model);
  return model;
}

async function show(nextRear) {
  turn.disabled = true;
  try {
    const next = await load(nextRear);
    if (active) {
      modes?.restoreStudio();
      scene.remove(active);
    }
    active = next;
    rear = nextRear;
    scene.add(active);
    frameModel(rear);
    resetGrip(rear);
    attach(active, rear);
    fitCloth(rear ? active : null);
    if (CHRISTMAS) {
      dress(active, rear);
      if (!OFF.has("snow")) startSnow(active, ornaments, rear);
      if (!ornaments.parent) scene.add(ornaments);
    }
    modes?.enableLooks(active, rear);
    const name = rear ? "Booty Boink Simulator" : "Boobies Boink Simulator";
    document.getElementById("name").textContent = name;
    document.title = `Booboink: ${name}`;
    showLoading(1);
  } catch (error) {
    console.error(error);
    loadFailed();
  }
  turn.disabled = !active;
}

turn.addEventListener("click", () => {
  addButton("turn");
  show(!rear);
});
// ?booty opens on the rear figure. Without it the second model loads only when someone turns around.
show(new URLSearchParams(location.search).has("booty"));
import("./modes.js").then((module) => {
  modes = module;
  if (active) modes.enableLooks(active, rear);
}).catch((error) => console.warn("Extra looks unavailable", error));

onBoink((hard, speed) => {
  modes?.flash(hard);
  addBoink(hard, dragging());
  playBoink(speed);
  // Android only, and only after a tap: before one the browser blocks the call and warns in the console.
  if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(HAPTIC_MS);
});

onJiggle(() => {
  addJiggle();
  shakeSnow();
});

let last = performance.now();
renderer.setAnimationLoop((now) => {
  const elapsed = Math.max(0, (now - last) / 1000), dt = Math.min(elapsed, MAX_FRAME_S);
  last = now;
  advance(dt);
  advanceCloth(dt);
  easeZoom(dt);
  if (ornaments.parent && ornaments.visible) {
    // Both the snow and the bell read posed vertices before the renderer runs.
    active.updateMatrixWorld(true);
    const strike = swingBell(dt);
    if (strike) ringBell(strike);
    fall(dt);
  }
  modes?.updateLook(elapsed);
  renderer.render(scene, camera);
  countFrame();
});
