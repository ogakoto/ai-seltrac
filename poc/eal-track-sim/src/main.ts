import csvText from "./data/test_alignment.csv?raw";
import { parseAlignmentCsv } from "./data/parseAlignmentCsv";
import { formatChainage, formatRadius } from "./geometry/alignment";
import {
  buildTrackNetwork,
  fitNetworkCamera,
  nearestSwitch,
  toggleSwitch,
} from "./network/trackNetwork";
import {
  drawScene,
  hitSwitch,
  screenToWorld,
  type Camera,
} from "./render/trackView";
import { createTrain, stepTrain, type TrainState } from "./sim/train";
import "./style.css";

const alignments = parseAlignmentCsv(csvText);
const network = buildTrackNetwork(alignments, 1);

for (const id of network.trackOrder) {
  const t = network.tracks[id];
  const worst = t.residuals
    .slice()
    .sort((a, b) => b.errorM - a.errorM)[0];
  console.info(
    `[${id}] elements=${t.elements.length} maxResidual=${worst?.errorM.toFixed(3) ?? "—"}`,
  );
}

const canvas = document.querySelector<HTMLCanvasElement>("#track")!;
const ctx = canvas.getContext("2d")!;

const hudTrack = document.querySelector("#hud-track")!;
const hudChainage = document.querySelector("#hud-chainage")!;
const hudSpeed = document.querySelector("#hud-speed")!;
const hudElement = document.querySelector("#hud-element")!;
const hudRadius = document.querySelector("#hud-radius")!;
const hudSwitch = document.querySelector("#hud-switch")!;
const chkLabels = document.querySelector<HTMLInputElement>("#chk-labels")!;
const switchList = document.querySelector("#switch-list")!;

let train: TrainState = createTrain(network, "NSL_Down");
let camera: Camera = { x: 0, y: 0, scale: 1 };
let showLabels = true;
let keys = new Set<string>();
let dragging = false;
let lastPointer = { x: 0, y: 0 };
let followTrain = true;
let suppressClick = false;

function shortName(id: string): string {
  return id.replace(/^NSL_/, "").replace(/_/g, " ");
}

function resize(): void {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function fit(): void {
  const rect = canvas.getBoundingClientRect();
  camera = fitNetworkCamera(network, rect.width, rect.height);
  followTrain = false;
}

function resetTrain(): void {
  train = createTrain(network, "NSL_Down");
  followTrain = true;
}

function renderSwitchPanel(): void {
  switchList.innerHTML = "";
  for (const sw of network.switches) {
    const pos = network.positions[sw.id] ?? "normal";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `switch-btn ${pos}`;
    btn.dataset.switchId = sw.id;
    btn.innerHTML = `<span class="sw-name">${sw.name}</span><span class="sw-pos">${pos === "reverse" ? "REVERSE" : "NORMAL"}</span>`;
    btn.title =
      pos === "reverse" ? sw.reverseLabel : sw.normalLabel;
    btn.addEventListener("click", () => {
      toggleSwitch(network, sw.id);
      renderSwitchPanel();
    });
    switchList.appendChild(btn);
  }
}

function toggleNearestSwitch(): void {
  const sw = nearestSwitch(network, train.trackId, train.chainage, 120);
  if (!sw) return;
  toggleSwitch(network, sw.id);
  renderSwitchPanel();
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
  if (e.code === "KeyT") {
    e.preventDefault();
    toggleNearestSwitch();
  }
});
window.addEventListener("keyup", (e) => keys.delete(e.code));

canvas.addEventListener("pointerdown", (e) => {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const hit = hitSwitch(network, camera, rect.width, rect.height, sx, sy, 18);
  if (hit) {
    toggleSwitch(network, hit);
    renderSwitchPanel();
    suppressClick = true;
    return;
  }
  dragging = true;
  suppressClick = false;
  followTrain = false;
  lastPointer = { x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointerup", () => {
  dragging = false;
});
canvas.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  if (Math.hypot(e.clientX - lastPointer.x, e.clientY - lastPointer.y) > 3) {
    suppressClick = true;
  }
  const dx = e.clientX - lastPointer.x;
  const dy = e.clientY - lastPointer.y;
  lastPointer = { x: e.clientX, y: e.clientY };
  camera.x -= dx / camera.scale;
  camera.y += dy / camera.scale;
});
canvas.addEventListener("click", () => {
  if (suppressClick) {
    suppressClick = false;
  }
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
    camera.scale = Math.min(40, Math.max(0.05, camera.scale * factor));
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
  train = stepTrain(train, network, dt);

  const track = network.tracks[train.trackId];
  if (followTrain && track) {
    const pose = track.poseAt(train.chainage);
    camera.x += (pose.x - camera.x) * Math.min(1, dt * 4);
    camera.y += (pose.y - camera.y) * Math.min(1, dt * 4);
  }

  drawScene(ctx, network, train, camera, {
    showLabels,
    t: now / 1000,
  });

  if (track) {
    const pose = track.poseAt(train.chainage);
    hudTrack.textContent = shortName(train.trackId);
    hudChainage.textContent = formatChainage(pose.chainage);
    hudSpeed.textContent = `${(train.speed * 3.6).toFixed(1)} km/h`;
    hudElement.textContent = pose.label;
    hudRadius.textContent = formatRadius(pose.radius);

    const near = nearestSwitch(network, train.trackId, train.chainage, 120);
    if (near) {
      const pos = network.positions[near.id] ?? "normal";
      hudSwitch.textContent = `${near.name}: ${pos === "reverse" ? "REVERSE" : "NORMAL"} (T)`;
    } else {
      hudSwitch.textContent = "—";
    }
  }

  requestAnimationFrame(frame);
}

resize();
fit();
followTrain = true;
renderSwitchPanel();
requestAnimationFrame(frame);
