import { EAL_DOWN_HUH } from "./data/ealDownHuh";
import {
  buildAlignment,
  formatChainage,
  formatRadius,
} from "./geometry/alignment";
import {
  drawScene,
  fitCamera,
  screenToWorld,
  type Camera,
} from "./render/trackView";
import { createTrain, stepTrain, type TrainState } from "./sim/train";
import "./style.css";

const alignment = buildAlignment(EAL_DOWN_HUH.name, EAL_DOWN_HUH.points, 0.5);
console.info(
  `[${alignment.name}] elements=${alignment.elements.length}`,
  "residuals(m)=",
  alignment.residuals.map((r) => `${r.type}:${r.errorM.toFixed(3)}`).join(", "),
);

const canvas = document.querySelector<HTMLCanvasElement>("#track")!;
const ctx = canvas.getContext("2d")!;

const hudChainage = document.querySelector("#hud-chainage")!;
const hudSpeed = document.querySelector("#hud-speed")!;
const hudElement = document.querySelector("#hud-element")!;
const hudRadius = document.querySelector("#hud-radius")!;
const chkLabels = document.querySelector<HTMLInputElement>("#chk-labels")!;

let train: TrainState = createTrain(alignment);
let camera: Camera = { x: 0, y: 0, scale: 1 };
let showLabels = true;
let keys = new Set<string>();
let dragging = false;
let lastPointer = { x: 0, y: 0 };
let followTrain = true;

function resize(): void {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function fit(): void {
  const rect = canvas.getBoundingClientRect();
  camera = fitCamera(alignment, rect.width, rect.height);
  followTrain = false;
}

function resetTrain(): void {
  train = createTrain(alignment);
  followTrain = true;
}

document.querySelector("#btn-reset")!.addEventListener("click", resetTrain);
document.querySelector("#btn-fit")!.addEventListener("click", fit);
chkLabels.addEventListener("change", () => {
  showLabels = chkLabels.checked;
});

window.addEventListener("keydown", (e) => {
  keys.add(e.code);
  if (["ArrowUp", "ArrowDown", "Space"].includes(e.code)) e.preventDefault();
  if (e.code === "Space") train = { ...train, throttle: 0, speed: 0 };
});
window.addEventListener("keyup", (e) => keys.delete(e.code));

canvas.addEventListener("pointerdown", (e) => {
  dragging = true;
  followTrain = false;
  lastPointer = { x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointerup", () => {
  dragging = false;
});
canvas.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  const rect = canvas.getBoundingClientRect();
  const dx = e.clientX - lastPointer.x;
  const dy = e.clientY - lastPointer.y;
  lastPointer = { x: e.clientX, y: e.clientY };
  // Convert screen delta to world
  camera.x -= dx / camera.scale;
  camera.y += dy / camera.scale;
  void rect;
});
canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const before = screenToWorld(camera, rect.width, rect.height, sx, sy);
    const factor = e.deltaY > 0 ? 0.9 : 1.1;
    camera.scale = Math.min(40, Math.max(0.4, camera.scale * factor));
    const after = screenToWorld(camera, rect.width, rect.height, sx, sy);
    camera.x += before.x - after.x;
    camera.y += before.y - after.y;
    followTrain = false;
  },
  { passive: false },
);

window.addEventListener("resize", () => {
  resize();
});

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  let throttle = 0;
  if (keys.has("KeyW") || keys.has("ArrowUp")) throttle += 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) throttle -= 1;
  train = { ...train, throttle };
  train = stepTrain(train, alignment, dt);

  if (followTrain) {
    const pose = alignment.poseAt(train.chainage);
    camera.x += (pose.x - camera.x) * Math.min(1, dt * 4);
    camera.y += (pose.y - camera.y) * Math.min(1, dt * 4);
  }

  const rect = canvas.getBoundingClientRect();
  drawScene(ctx, alignment, train, camera, {
    showLabels,
    t: now / 1000,
  });

  const pose = alignment.poseAt(train.chainage);
  hudChainage.textContent = formatChainage(pose.chainage);
  hudSpeed.textContent = `${((train.speed * 3.6).toFixed(1))} km/h`;
  hudElement.textContent = pose.label;
  hudRadius.textContent = formatRadius(pose.radius);

  void rect;
  requestAnimationFrame(frame);
}

resize();
fit();
followTrain = true;
requestAnimationFrame(frame);
