import csvText from "./data/tml_alignment.csv?raw";
import type { ChainageDisplayMode, ControlPoint } from "./data/types";
import {
  formatChainageAt,
  formatRawChainage,
  parseAlignmentCsv,
} from "./data/parseAlignmentCsv";
import { normalizeNonMainlineToMainSense } from "./data/normalizeViaSense";
import { formatRadius } from "./geometry/alignment";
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

const parsed = parseAlignmentCsv(csvText);
const normalized = normalizeNonMainlineToMainSense(parsed);
const alignments = normalized.alignments;
for (const n of normalized.notes) console.info(`[normalize] ${n}`);
if (normalized.reversed.length) {
  console.info(
    `[normalize] reversed ${normalized.reversed.length} non-mainline alignment(s) to TML chainage sense`,
  );
}

const network = buildTrackNetwork(alignments, 2);
const sheetPointsByTrack: Record<string, ControlPoint[]> = Object.fromEntries(
  alignments.map((a) => [a.name, a.sheetPoints]),
);

for (const id of network.trackOrder) {
  const t = network.tracks[id];
  const worst = t.residuals
    .slice()
    .sort((a, b) => b.errorM - a.errorM)[0];
  console.info(
    `[${id}] elements=${t.elements.length} maxResidual=${worst?.errorM.toFixed(3) ?? "—"}`,
  );
}
for (const w of network.warnings) {
  console.warn(`[warning] ${w}`);
}

const canvas = document.querySelector<HTMLCanvasElement>("#track")!;
const ctx = canvas.getContext("2d")!;

const hudTrack = document.querySelector("#hud-track")!;
const hudChainage = document.querySelector("#hud-chainage")!;
const hudChainageLabel = document.querySelector("#hud-chainage")!
  .previousElementSibling as HTMLElement | null;
const hudSpeed = document.querySelector("#hud-speed")!;
const hudElement = document.querySelector("#hud-element")!;
const hudRadius = document.querySelector("#hud-radius")!;
const hudSwitch = document.querySelector("#hud-switch")!;
const chkLabels = document.querySelector<HTMLInputElement>("#chk-labels")!;
const chkRawCh = document.querySelector<HTMLInputElement>("#chk-raw-ch")!;
const switchList = document.querySelector("#switch-list")!;
const warnBox = document.querySelector("#warn-list");
const cpAlign = document.querySelector<HTMLSelectElement>("#cp-align")!;
const cpBody = document.querySelector<HTMLTableSectionElement>("#cp-body")!;
const cpCount = document.querySelector("#cp-count")!;
const cpMode = document.querySelector("#cp-mode")!;

let train: TrainState = createTrain(network, "TML_Down");
let camera: Camera = { x: 0, y: 0, scale: 1 };
let showLabels = true;
let chainageMode: ChainageDisplayMode = "internal";
let keys = new Set<string>();
let dragging = false;
let lastPointer = { x: 0, y: 0 };
let followTrain = true;
let suppressClick = false;

function displayPointsFor(alnName: string): ControlPoint[] {
  const aln = alignments.find((a) => a.name === alnName);
  if (!aln) return [];
  return chainageMode === "raw" ? aln.sheetPoints : aln.points;
}

function shortName(id: string): string {
  return id.replace(/^TML_/, "").replace(/_/g, " ");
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
  train = createTrain(network, "TML_Down");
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
    btn.title = pos === "reverse" ? sw.reverseLabel : sw.normalLabel;
    btn.addEventListener("click", () => {
      toggleSwitch(network, sw.id);
      renderSwitchPanel();
    });
    switchList.appendChild(btn);
  }
}

function renderWarnings(): void {
  if (!warnBox) return;
  warnBox.innerHTML = "";
  for (const w of network.warnings) {
    const li = document.createElement("li");
    li.textContent = w;
    warnBox.appendChild(li);
  }
}

function populateCpAlignSelect(): void {
  const prev = cpAlign.value;
  cpAlign.innerHTML = "";
  const total = alignments.reduce(
    (n, a) => n + displayPointsFor(a.name).length,
    0,
  );
  const allOpt = document.createElement("option");
  allOpt.value = "*";
  allOpt.textContent = `All alignments (${total} pts)`;
  cpAlign.appendChild(allOpt);
  const names = alignments.map((a) => a.name).sort((a, b) => a.localeCompare(b));
  for (const name of names) {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = `${name} (${displayPointsFor(name).length})`;
    cpAlign.appendChild(opt);
  }
  cpAlign.value = names.includes(prev) || prev === "*" ? prev : "*";
}

function renderControlPoints(): void {
  const name = cpAlign.value;
  cpBody.innerHTML = "";
  cpMode.textContent =
    chainageMode === "raw" ? "Mode: raw + EQN" : "Mode: internal";

  const rows: {
    align: string;
    index: number;
    type: string;
    continuous: number;
    raw?: number;
    prefix?: string;
    isEqn: boolean;
  }[] = [];

  const pushAln = (alnName: string) => {
    const pts = displayPointsFor(alnName);
    pts.forEach((p, i) => {
      rows.push({
        align: alnName,
        index: i + 1,
        type: p.type,
        continuous: p.chainage,
        raw: p.rawChainage,
        prefix: p.chainagePrefix,
        isEqn: p.type === "EQNBK" || p.type === "EQNAHD",
      });
    });
  };

  if (name === "*") {
    for (const aln of [...alignments].sort((a, b) => a.name.localeCompare(b.name))) {
      pushAln(aln.name);
    }
  } else {
    pushAln(name);
  }

  const first = rows[0];
  const last = rows[rows.length - 1];
  const rangeLabel =
    chainageMode === "raw"
      ? `${formatRawChainage(first?.prefix, first?.raw ?? first?.continuous ?? 0)} … ${formatRawChainage(last?.prefix, last?.raw ?? last?.continuous ?? 0)}`
      : `${first?.continuous.toFixed(2) ?? "—"} … ${last?.continuous.toFixed(2) ?? "—"} m`;

  cpCount.textContent =
    name === "*"
      ? `${rows.length} points across ${alignments.length} alignments`
      : `${rows.length} points · ${rangeLabel}`;

  const showAlign = name === "*";
  const thead = document.querySelector("#cp-table thead tr");
  if (thead) {
    if (chainageMode === "raw") {
      thead.innerHTML = showAlign
        ? `<th>Alignment</th><th>#</th><th>Type</th><th>Prefix</th><th>Raw chainage</th><th>Internal (m)</th>`
        : `<th>#</th><th>Type</th><th>Prefix</th><th>Raw chainage</th><th>Internal (m)</th>`;
    } else {
      thead.innerHTML = showAlign
        ? `<th>Alignment</th><th>#</th><th>Type</th><th>Internal (m)</th>`
        : `<th>#</th><th>Type</th><th>Internal (m)</th>`;
    }
  }

  for (const r of rows) {
    const tr = document.createElement("tr");
    if (r.isEqn) tr.classList.add("eqn");
    const cells = showAlign
      ? `<td class="mono">${r.align}</td><td class="mono">${r.index}</td>`
      : `<td class="mono">${r.index}</td>`;
    if (chainageMode === "raw") {
      tr.innerHTML = `
        ${cells}
        <td>${r.type}</td>
        <td class="mono">${r.prefix || "—"}</td>
        <td class="mono">${r.raw != null ? r.raw.toFixed(3) : "—"}</td>
        <td class="mono">${r.continuous.toFixed(3)}</td>`;
    } else {
      tr.innerHTML = `
        ${cells}
        <td>${r.type}</td>
        <td class="mono">${r.continuous.toFixed(3)}</td>`;
    }
    tr.addEventListener("click", () => {
      const track = network.tracks[r.align];
      if (!track) return;
      const pose = track.poseAt(r.continuous);
      camera.x = pose.x;
      camera.y = pose.y;
      camera.scale = Math.max(camera.scale, 4);
      followTrain = false;
      train = {
        ...train,
        trackId: r.align,
        chainage: r.continuous,
        speed: 0,
        throttle: 0,
      };
    });
    cpBody.appendChild(tr);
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
chkRawCh.addEventListener("change", () => {
  chainageMode = chkRawCh.checked ? "raw" : "internal";
  if (hudChainageLabel) {
    hudChainageLabel.textContent =
      chainageMode === "raw" ? "Raw ch." : "Chainage";
  }
  populateCpAlignSelect();
  renderControlPoints();
});
cpAlign.addEventListener("change", () => renderControlPoints());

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
  if (suppressClick) suppressClick = false;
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
    camera.scale = Math.min(40, Math.max(0.02, camera.scale * factor));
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
    chainageMode,
    sheetPointsByTrack,
  });

  if (track) {
    const pose = track.poseAt(train.chainage);
    const aln = alignments.find((a) => a.name === train.trackId);
    hudTrack.textContent = shortName(train.trackId);
    hudChainage.textContent = formatChainageAt(
      aln,
      pose.chainage,
      chainageMode,
    );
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
renderWarnings();
populateCpAlignSelect();
renderControlPoints();
requestAnimationFrame(frame);
