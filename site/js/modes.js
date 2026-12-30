// The look button: Studio and the eight other looks, which swap every mesh to one shared shader.
import * as THREE from "three";
import { ornaments, swingBell } from "./christmas.js";
import { addButton } from "./totals.js";
import { studioMap } from "./finishes.js";
import { enableHeat, heat, heatScale, updateHeat } from "./heat.js";
import { film, warmth } from "./imaging.js";
import { materialFor, noiseMap, surface } from "./look.js";
import { springs } from "./physics.js";
import { fragmentShader, vertexShader } from "./shaders.js";
import { fade, thermalCamera } from "./stage.js";
import { strainGeometry } from "./strain.js";
import { words } from "./words.js";

const LOOKS = [
  ["STUDIO", ""],
  ["THERMAL", "#210f46"],
  ["MESH", "#37404b"],
  ["XRAY", "#020608"],
  ["METAL", "#454955"],
  ["BUBBLE", "#09091a"],
  ["JELLY", "#6b1225"],
  ["STRESS", "#273344"],
  ["TOUCH", "#172631"],
];
const MODE = Object.fromEntries(LOOKS.map(([name], i) => [name, i]));
const word = (mode) => LOOKS[mode][0].toLowerCase();
const HOT_SPEED = 0.45, WARM_RATE = 6, COOL_RATE = 1.2, FLASH_RATE = 5, SOFT_FLASH = 0.76;
const MM_PER_M = 1000;
const button = document.getElementById("look"), views = new WeakMap();
let skinSuit = false;
let view, parts, studioLights;
const uniforms = {
  uFade: fade, uMode: { value: MODE.STUDIO }, uTime: { value: 0 },
  uSpeed: { value: new THREE.Vector2() }, uFlash: { value: 0 }, uMotion: { value: 0 },
  uHeat: { value: heat }, uHeatScale: heatScale,
  uMap: { value: null }, uNoise: { value: null }, mapScale: { value: 1 },
};

function filter({ fabric, cup, lift }) {
  return new THREE.ShaderMaterial({
    vertexShader, fragmentShader, defines: MODE, toneMapped: false,
    uniforms: { ...uniforms, uCloth: { value: fabric }, uCup: { value: cup }, uLift: { value: lift } },
  });
}

// figure is the model's entry in figures.js.
export function enableLooks(model, figure) {
  if (!views.has(model)) {
    const meshes = [];
    model.traverse((mesh) => {
      if (!mesh.isMesh) return;
      meshes.push({ mesh, surface: surface(mesh), geometry: mesh.geometry, original: mesh.material, studio: mesh.material });
    });
    views.set(model, { meshes, figure });
  }
  view = views.get(model);
  uniforms.mapScale.value = MM_PER_M / figure.film;
  parts = view.meshes;
  show(uniforms.uMode.value);
  button.disabled = false;
}

// Snow and trim need the original indexed meshes when this model returns.
export function setSkinSuit(enabled) {
  skinSuit = enabled;
  if (!parts) return;
  for (const part of parts) {
    part.studio = materialFor(part.mesh, enabled, part.original);
  }
  if (uniforms.uMode.value === MODE.STUDIO) restoreStudio();
}

export function restoreStudio() {
  for (const { mesh, geometry, studio } of parts) {
    mesh.geometry = geometry;
    mesh.material = studio;
    mesh.castShadow = mesh.receiveShadow = true;
  }
}

function show(mode) {
  const glow = LOOKS[mode][1], name = words[word(mode)];
  const studio = mode === MODE.STUDIO;
  uniforms.uMode.value = mode;
  uniforms.uFlash.value = 0;
  uniforms.uMotion.value = 0;
  uniforms.uSpeed.value.set(0, 0);
  const thermal = mode === MODE.THERMAL;
  thermalCamera(thermal);
  enableHeat(thermal || mode === MODE.TOUCH, thermal, view.figure.heat);
  if (!studio) uniforms.uNoise.value = noiseMap();
  if (thermal || mode === MODE.XRAY) {
    const { figure } = view;
    uniforms.uMap.value = thermal ? (view.temperature ??= warmth(figure)) : (view.radiograph ??= film(figure));
  } else if (mode === MODE.METAL || mode === MODE.BUBBLE || mode === MODE.JELLY) {
    uniforms.uMap.value = studioLights ??= studioMap();
  }
  ornaments.visible = studio;
  if (studio) {
    restoreStudio();
    if (ornaments.parent) swingBell(0);
  } else for (const part of parts) {
    const { mesh, geometry } = part;
    // Separate triangle corners only when the mesh viewer needs barycentric coordinates.
    if (mode === MODE.MESH) mesh.geometry = part.triangles ??= geometry.toNonIndexed();
    else if (mode === MODE.STRESS) mesh.geometry = part.strain ??= strainGeometry(geometry);
    else mesh.geometry = geometry;
    mesh.material = part.filter ??= filter(part.surface);
    mesh.castShadow = mesh.receiveShadow = false;
  }
  document.body.style.setProperty("--glow", glow);
  document.body.classList.toggle("filtered", !studio);
  button.querySelector("span").textContent = name;
  button.title = words.next + words[word((mode + 1) % LOOKS.length)];
  button.setAttribute("aria-label", name + ". " + button.title);
}

button.addEventListener("click", () => {
  const mode = (uniforms.uMode.value + 1) % LOOKS.length;
  show(mode);
  if (mode !== MODE.STUDIO) addButton(word(mode));
});

export function flash(hard) {
  if (uniforms.uMode.value === MODE.THERMAL) uniforms.uFlash.value = hard ? 1 : SOFT_FLASH;
}

export function updateLook(dt) {
  const mode = uniforms.uMode.value;
  if (mode === MODE.STUDIO) return;
  uniforms.uTime.value += dt;
  if (mode === MODE.METAL) {
    const moving = Math.min(1, (springs[0].v.length() + springs[1].v.length()) / HOT_SPEED);
    uniforms.uMotion.value = THREE.MathUtils.damp(uniforms.uMotion.value, moving, WARM_RATE, dt);
  }
  if (mode === MODE.THERMAL) {
    uniforms.uFlash.value *= Math.exp(-FLASH_RATE * dt);
    const speed = uniforms.uSpeed.value;
    for (let i = 0; i < springs.length; i++) {
      const current = speed.getComponent(i), target = Math.min(1, springs[i].v.length() / HOT_SPEED);
      speed.setComponent(i, THREE.MathUtils.damp(current, target, target > current ? WARM_RATE : COOL_RATE, dt));
    }
  }
  updateHeat(dt, parts);
}
