// Entry: loads a figure, dresses it, turns from one figure to the next, and runs the frame loop.
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { advanceCloth, fitCloth } from "./cloth.js";
import { addBoink, addButton, addJiggle } from "./totals.js";
import { FIGURES, OUTFIT } from "./figures.js";
import { countFrame, loadFailed, showLoading } from "./hud.js";
import { dragging, resetGrip } from "./input.js";
import { materialFor } from "./look.js";
import { advance, attach, onBoink, onJiggle } from "./physics.js";
import { cheer } from "./race.js";
import { arrive, shimmy } from "./shimmy.js";
import { OFF, camera, easeZoom, frameModel, renderer, scene } from "./stage.js";
import { dress, ornaments, swingBell } from "./christmas.js";
import { fall, shakeSnow, startSnow } from "./snow.js";
import { playBoink, ringBell } from "./sound.js";

// The loading bar fills to LOADED_SHARE while the file arrives and completes when the figure is on show.
const MAX_FRAME_S = 0.05, HAPTIC_MS = 12, LOADED_SHARE = 0.95;
const ORDER = Object.values(FIGURES);
const turn = document.getElementById("turn"), models = new Map();
const after = (one) => ORDER[(ORDER.indexOf(one) + 1) % ORDER.length];
let modes, active, figure, skinSuit = false;

async function load(next) {
  if (models.has(next)) return models.get(next);
  const { scene: model } = await new GLTFLoader().loadAsync(next.file, (progress) =>
    showLoading(progress.total ? LOADED_SHARE * progress.loaded / progress.total : 0));
  model.traverse((ob) => {
    if (!ob.isMesh) return;
    ob.material = materialFor(ob);
    ob.castShadow = ob.receiveShadow = true;
    ob.frustumCulled = false;
  });
  models.set(next, model);
  return model;
}

async function show(next) {
  turn.disabled = true;
  try {
    const model = await load(next);
    if (active) {
      modes?.restoreStudio();
      scene.remove(active);
    }
    active = model;
    figure = next;
    scene.add(active);
    frameModel(figure.frame);
    resetGrip(figure.grip);
    attach(active, figure.rig);
    fitCloth(active, figure);
    if (OUTFIT.festive) {
      dress(active, figure);
      if (!OFF.has("snow")) startSnow(active, ornaments, figure.snow);
      if (!ornaments.parent) scene.add(ornaments);
    }
    modes?.enableLooks(active, figure);\n    modes?.setSkinSuit(skinSuit);
    document.getElementById("name").textContent = `${figure.name} Boink Simulator`;
    document.title = `Booboink: ${figure.name} Boink Simulator`;
    turn.querySelector("path").setAttribute("d", after(figure).icon);
    turn.lastElementChild.textContent = after(figure).name;
    showLoading(1);
  } catch (error) {
    console.error(error);
    loadFailed();
  }
  turn.disabled = !active;
}

const suit = document.getElementById("suit");\nsuit.addEventListener("click", () => {\n  skinSuit = !skinSuit;\n  suit.setAttribute("aria-pressed", String(skinSuit));\n  suit.textContent = skinSuit ? "Bikini" : "Skin-tone suit";\n  modes?.setSkinSuit(skinSuit);\n});\n\nturn.addEventListener("click", () => {
  addButton("turn");
  show(after(figure)).then(arrive);
});
// A figure's query word in the address opens on it. Any other model loads only when someone turns to it.
const params = new URLSearchParams(location.search);
show(ORDER.find((entry) => entry.query && params.has(entry.query)) ?? ORDER[0]);
import("./modes.js").then((module) => {
  modes = module;
  if (active) { modes.enableLooks(active, figure); modes.setSkinSuit(skinSuit); }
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
  cheer();
  shakeSnow();
});

let last = performance.now();
renderer.setAnimationLoop((now) => {
  const elapsed = Math.max(0, (now - last) / 1000), dt = Math.min(elapsed, MAX_FRAME_S);
  last = now;
  shimmy(now / 1000, active, figure);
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
