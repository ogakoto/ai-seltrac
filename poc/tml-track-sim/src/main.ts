import type { ChainageDisplayMode, ControlPoint, NamedAlignment } from "./data/types";
import {
  formatChainageAt,
  formatRawChainage,
} from "./data/parseAlignmentCsv";
import {
  controlPointsFromNetwork,
  loadTmlRuntime,
} from "./data/tmlRuntime";
import { formatGradeHud, formatRadius } from "./geometry/alignment";
import {
  fitNetworkCamera,
  nearestSwitch,
  setSwitch,
  toggleSwitch,
  type SwitchPosition,
} from "./network/trackNetwork";
import {
  drawScene,
  fitCameraToTracks,
  hitSwitch,
  screenToWorld,
  trackColor,
  type Camera,
} from "./render/trackView";
import { createTrain, stepTrain, type TrainState } from "./sim/train";
import { SyncClient } from "./sync/SyncClient";
import type { SyncStatus } from "./sync/SyncClient";
import "./style.css";

const REMOTE_TRAIN_STALE_MS = 1500;

async function boot() {
const runtime = await loadTmlRuntime();
for (const n of runtime.notes) console.info(`[tml] ${n}`);
console.info(`[tml] data mode=${runtime.mode}`);

const network = runtime.network;
const cpFromNet = controlPointsFromNetwork(network);
const alignments: NamedAlignment[] =
  runtime.alignments ??
  network.trackOrder.map((name) => {
    const pts = cpFromNet[name] ?? [];
    return { name, points: pts, sheetPoints: pts };
  });
const sheetPointsByTrack: Record<string, ControlPoint[]> =
  runtime.alignments
    ? Object.fromEntries(
        runtime.alignments.map((a) => [a.name, a.sheetPoints]),
      )
    : cpFromNet;

for (const w of network.warnings) {
  console.warn(`[warning] ${w}`);
}

const defaultSpawn =
  network.tracks.TML_Down?.name ??
  network.tracks.DEMO_Down?.name ??
  network.trackOrder[0];

const canvas = document.querySelector<HTMLCanvasElement>("#track")!;
const ctx = canvas.getContext("2d")!;

const hudTrack = document.querySelector("#hud-track")!;
const hudChainage = document.querySelector("#hud-chainage")!;
const hudChainageLabel = document.querySelector("#hud-chainage")!
  .previousElementSibling as HTMLElement | null;
const hudSpeed = document.querySelector("#hud-speed")!;
const hudElement = document.querySelector("#hud-element")!;
const hudRadius = document.querySelector("#hud-radius")!;
const hudVaElement = document.querySelector("#hud-va-element")!;
const hudGrade = document.querySelector("#hud-grade")!;
const hudSwitch = document.querySelector("#hud-switch")!;
const hudSync = document.querySelector<HTMLElement>("#hud-sync")!;
const chkLabels = document.querySelector<HTMLInputElement>("#chk-labels")!;
const chkRawCh = document.querySelector<HTMLInputElement>("#chk-raw-ch")!;
const switchList = document.querySelector("#switch-list")!;
const warnBox = document.querySelector("#warn-list");
const cpAlign = document.querySelector<HTMLSelectElement>("#cp-align")!;
const cpBody = document.querySelector<HTMLTableSectionElement>("#cp-body")!;
const cpCount = document.querySelector("#cp-count")!;
const cpMode = document.querySelector("#cp-mode")!;
const legendList = document.querySelector("#track-legend-list")!;
const btnClearHighlight = document.querySelector<HTMLButtonElement>(
  "#btn-clear-highlight",
)!;

let train: TrainState = createTrain(network, defaultSpawn);
let camera: Camera = { x: 0, y: 0, scale: 1 };
let showLabels = true;
let chainageMode: ChainageDisplayMode = "internal";
let highlightedTracks = new Set<string>();
let keys = new Set<string>();
let dragging = false;
let lastPointer = { x: 0, y: 0 };
let followTrain = true;
let suppressClick = false;
type RemoteTrain = TrainState & { id: string; at: number };
const remoteTrains = new Map<string, RemoteTrain>();
let syncStatus: SyncStatus = {
  connected: false,
  peerCount: 0,
  roomId: "tml",
};

const sync = new SyncClient({ role: "map2d" });

function updateSyncHud(status: SyncStatus = syncStatus): void {
  syncStatus = status;
  const linked = status.connected && status.peerCount > 1;
  hudSync.dataset.state = !status.connected
    ? "offline"
    : linked
      ? "linked"
      : "online";
  hudSync.textContent = !status.connected
    ? "offline"
    : linked
      ? `linked · ${status.peerCount}`
      : `online · ${status.peerCount}`;
}

function applyPositionsSnapshot(
  positions: Record<string, SwitchPosition>,
): void {
  for (const [id, pos] of Object.entries(positions)) {
    setSwitch(network, id, pos);
  }
  renderSwitchPanel();
}

function throwLocal(switchId: string): SwitchPosition {
  const pos = toggleSwitch(network, switchId);
  sync.sendSwitchSet(switchId, pos);
  renderSwitchPanel();
  return pos;
}

function upsertRemoteTrain(
  id: string,
  pose: {
    trackId: string;
    chainage: number;
    speed: number;
    throttle?: number;
  },
): void {
  remoteTrains.set(id, {
    id,
    trackId: pose.trackId,
    chainage: pose.chainage,
    speed: pose.speed,
    throttle: pose.throttle ?? 0,
    at: performance.now(),
  });
}

function pruneRemoteTrains(now: number): RemoteTrain[] {
  const live: RemoteTrain[] = [];
  for (const [id, rt] of remoteTrains) {
    if (now - rt.at > REMOTE_TRAIN_STALE_MS) remoteTrains.delete(id);
    else live.push(rt);
  }
  return live;
}

function usingRemoteTrains(live: RemoteTrain[]): boolean {
  return syncStatus.connected && live.length > 0;
}

/** Sticky follow target so camera/HUD don't thrash between peers. */
let followRemoteId: string | null = null;

function primaryRemote(live: RemoteTrain[]): RemoteTrain | null {
  if (!live.length) {
    followRemoteId = null;
    return null;
  }
  if (followRemoteId) {
    const kept = live.find((r) => r.id === followRemoteId);
    if (kept) return kept;
  }
  live.sort((a, b) => a.id.localeCompare(b.id));
  followRemoteId = live[0].id;
  return live[0];
}

sync.setHandlers({
  onStatus: updateSyncHud,
  onWelcome: (msg) => {
    applyPositionsSnapshot(msg.positions);
    remoteTrains.clear();
    const snapshot = msg.trains ?? {};
    for (const [id, pose] of Object.entries(snapshot)) {
      if (id === sync.clientId) continue;
      upsertRemoteTrain(id, pose);
    }
    if (!Object.keys(snapshot).length && msg.train) {
      const id = msg.train.from ?? "legacy";
      upsertRemoteTrain(id, msg.train);
    }
    if (remoteTrains.size) followTrain = true;
  },
  onSwitchSet: (msg) => {
    setSwitch(network, msg.switchId, msg.position);
    renderSwitchPanel();
  },
  onTrainPose: (msg) => {
    if (msg.from === sync.clientId) return;
    upsertRemoteTrain(msg.from, msg);
  },
  onTrainLeave: (msg) => {
    remoteTrains.delete(msg.clientId);
  },
});
sync.connect();
updateSyncHud(sync.status);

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
  train = createTrain(network, defaultSpawn);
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
      throwLocal(sw.id);
    });
    switchList.appendChild(btn);
  }
}

function focusHighlighted(): void {
  if (!highlightedTracks.size) return;
  const rect = canvas.getBoundingClientRect();
  const tracks = [...highlightedTracks]
    .map((id) => network.tracks[id])
    .filter(Boolean);
  const next = fitCameraToTracks(tracks, rect.width, rect.height, 56);
  if (!next) return;
  camera = next;
  followTrain = false;
}

function setHighlight(ids: Iterable<string>, focus = true): void {
  highlightedTracks = new Set(ids);
  renderTrackLegend();
  if (focus && highlightedTracks.size) focusHighlighted();
}

function toggleTrackHighlight(id: string): void {
  if (highlightedTracks.has(id)) highlightedTracks.delete(id);
  else highlightedTracks.add(id);
  renderTrackLegend();
  if (highlightedTracks.size) focusHighlighted();
}

function renderTrackLegend(): void {
  legendList.innerHTML = "";
  btnClearHighlight.hidden = highlightedTracks.size === 0;

  const rows = [...network.trackOrder].sort((a, b) => a.localeCompare(b));

  for (const id of rows) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "legend-btn";
    if (highlightedTracks.has(id)) btn.classList.add("highlighted");
    const color = trackColor(id);
    btn.style.setProperty("--swatch", color);
    btn.title = `${id} — click to toggle highlight`;
    btn.innerHTML = `<span class="legend-swatch" aria-hidden="true"></span><span class="legend-label">${shortName(id)}</span>`;
    btn.addEventListener("click", () => toggleTrackHighlight(id));
    legendList.appendChild(btn);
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
      setHighlight([r.align], false);
    });
    cpBody.appendChild(tr);
  }
}

function toggleNearestSwitch(): void {
  const sw = nearestSwitch(network, train.trackId, train.chainage, 120);
  if (!sw) return;
  throwLocal(sw.id);
}

document.querySelector("#btn-reset")!.addEventListener("click", resetTrain);
document.querySelector("#btn-fit")!.addEventListener("click", fit);
btnClearHighlight.addEventListener("click", () => setHighlight([], false));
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
    throwLocal(hit);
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

  const liveRemotes = pruneRemoteTrains(now);
  const linkedRemotes = usingRemoteTrains(liveRemotes);
  const focus = linkedRemotes ? primaryRemote(liveRemotes)! : null;

  if (!linkedRemotes) {
    let throttle = 0;
    if (keys.has("KeyW") || keys.has("ArrowUp")) throttle += 1;
    if (keys.has("KeyS") || keys.has("ArrowDown")) throttle -= 1;
    train = { ...train, throttle };
    train = stepTrain(train, network, dt);
  } else if (focus) {
    train = {
      trackId: focus.trackId,
      chainage: focus.chainage,
      speed: focus.speed,
      throttle: focus.throttle,
    };
  }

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
    highlightedTracks,
    sheetPointsByTrack,
    remoteTrains: liveRemotes,
    hideLocalTrain: linkedRemotes,
  });

  if (track) {
    const pose = track.poseAt(train.chainage);
    const aln = alignments.find((a) => a.name === train.trackId);
    const peerTag =
      linkedRemotes && liveRemotes.length > 1
        ? ` · ${liveRemotes.length} trains`
        : linkedRemotes
          ? " · remote"
          : "";
    hudTrack.textContent = shortName(train.trackId) + peerTag;
    hudChainage.textContent = formatChainageAt(
      aln,
      pose.chainage,
      chainageMode,
    );
    hudSpeed.textContent = `${(train.speed * 3.6).toFixed(1)} km/h`;
    hudElement.textContent = pose.label;
    hudRadius.textContent = formatRadius(pose.radius);
    hudVaElement.textContent = pose.vaLabel;
    hudGrade.textContent = formatGradeHud(
      pose.gradePercent,
      pose.gradeFrom,
      pose.gradeTo,
    );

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
renderTrackLegend();
renderWarnings();
populateCpAlignSelect();
renderControlPoints();
requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error("[tml-track-sim] boot failed", err);
});
