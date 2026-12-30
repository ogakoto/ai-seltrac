import { loadTmlRuntime } from "@tml/data/tmlRuntime";
import {
  setSwitch,
  type SwitchPosition,
  type TrackNetwork,
} from "@tml/network/trackNetwork";
import { createTrain, stepTrain, type TrainState } from "@tml/sim/train";
import { SyncClient } from "@tml/sync/SyncClient";
import * as THREE from "three";
import { updateDriveCamera, type CameraMode } from "./render/camera";
import { createDriveScene, resizeDriveScene } from "./render/scene";
import {
  buildSwitchMarkers,
  buildTrackMeshes,
  syncSwitchMarkerColors,
} from "./render/trackMesh";
import {
  createTrainMesh,
  remoteAccentForClient,
  syncTrainMesh,
  travelDirFromSpeed,
} from "./render/trainMesh";
import "./style.css";
import { bindHud, updateHud, updateSyncHud } from "./ui/hud";
import {
  cycleFocus,
  focusNearest,
  nearbySwitches,
  throwFocused,
} from "./ui/switchPanel";

const TRAIN_POSE_HZ = 15;
const REMOTE_STALE_MS = 1500;

interface RemotePeer {
  mesh: THREE.Group;
  state: TrainState;
  at: number;
}

const canvas = document.querySelector<HTMLCanvasElement>("#view")!;
const spawnSelect = document.querySelector<HTMLSelectElement>("#spawn-track")!;
const btnRespawn = document.querySelector<HTMLButtonElement>("#btn-respawn")!;

async function boot() {
console.info("[tml-drive-3d] loading network…");
const runtime = await loadTmlRuntime();
for (const n of runtime.notes) console.info(`[tml] ${n}`);
const network: TrackNetwork = runtime.network;
console.info(
  `[tml-drive-3d] mode=${runtime.mode} tracks=${network.trackOrder.length} switches=${network.switches.length} transfers=${network.transfers.length}`,
);
for (const w of network.warnings) console.warn(`[warning] ${w}`);

const drive = createDriveScene(canvas);
const tracks = buildTrackMeshes(network);
drive.root.add(tracks);
const { group: switchGroup, byId: switchMeshes } = buildSwitchMarkers(network);
drive.root.add(switchGroup);
const trainMesh = createTrainMesh({ name: "train-local" });
drive.root.add(trainMesh);
const remotes = new Map<string, RemotePeer>();

// Snap camera once train pose exists after first HUD tick
let cameraBootstrapped = false;

function upsertRemote(
  clientId: string,
  pose: {
    trackId: string;
    chainage: number;
    speed: number;
    throttle?: number;
  },
): void {
  let peer = remotes.get(clientId);
  if (!peer) {
    const mesh = createTrainMesh({
      name: `train-remote-${clientId}`,
      accent: remoteAccentForClient(clientId),
      body: 0xc5d0dc,
    });
    drive.root.add(mesh);
    peer = {
      mesh,
      state: {
        trackId: pose.trackId,
        chainage: pose.chainage,
        speed: pose.speed,
        throttle: pose.throttle ?? 0,
      },
      at: performance.now(),
    };
    remotes.set(clientId, peer);
  } else {
    peer.state = {
      trackId: pose.trackId,
      chainage: pose.chainage,
      speed: pose.speed,
      throttle: pose.throttle ?? 0,
    };
    peer.at = performance.now();
  }
}

function removeRemote(clientId: string): void {
  const peer = remotes.get(clientId);
  if (!peer) return;
  drive.root.remove(peer.mesh);
  peer.mesh.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) m.dispose();
    }
  });
  remotes.delete(clientId);
}

function syncRemoteMeshes(now: number, orientSmooth: number): void {
  for (const [id, peer] of [...remotes]) {
    if (now - peer.at > REMOTE_STALE_MS) {
      removeRemote(id);
      continue;
    }
    const track = network.tracks[peer.state.trackId];
    if (!track) continue;
    const pose = track.poseAt(peer.state.chainage);
    const travelDir = travelDirFromSpeed(peer.state.speed, peer.state.throttle);
    const lookS = Math.min(
      track.sMax,
      Math.max(track.sMin, peer.state.chainage + travelDir * 8),
    );
    syncTrainMesh(
      peer.mesh,
      pose,
      track.poseAt(lookS),
      travelDir,
      orientSmooth,
    );
  }
}

const preferredSpawns = [
  "TML_Down",
  "TML_Up",
  "DEMO_Down",
  "TMC_Stabling_Track_2",
  "TMC_TT2",
  "PHD_W1",
  "HHS_Launching_Track",
];
for (const id of preferredSpawns) {
  if (network.tracks[id]) {
    const opt = document.createElement("option");
    opt.value = id;
    opt.textContent = id;
    spawnSelect.appendChild(opt);
  }
}
for (const id of network.trackOrder) {
  if (preferredSpawns.includes(id)) continue;
  const opt = document.createElement("option");
  opt.value = id;
  opt.textContent = id;
  spawnSelect.appendChild(opt);
}

const defaultSpawn =
  spawnSelect.value ||
  network.tracks.TML_Down?.name ||
  network.tracks.DEMO_Down?.name ||
  network.trackOrder[0];
let train: TrainState = createTrain(network, defaultSpawn);
let cameraMode: CameraMode = "chase";
let focusedSwitchId: string | null = null;
let nearby: ReturnType<typeof nearbySwitches> = [];

const sync = new SyncClient({ role: "drive3d" });
const hud = bindHud();

function applyPositionsSnapshot(
  positions: Record<string, SwitchPosition>,
): void {
  for (const [id, pos] of Object.entries(positions)) {
    setSwitch(network, id, pos);
  }
  refreshSwitchUi();
}

function throwLocal(switchId: string | null): void {
  const result = throwFocused(network, switchId);
  if (!result) return;
  sync.sendSwitchSet(result.switchId, result.position);
  refreshSwitchUi();
}

sync.setHandlers({
  onStatus: (status) => updateSyncHud(hud, status),
  onWelcome: (msg) => {
    applyPositionsSnapshot(msg.positions);
    for (const id of [...remotes.keys()]) removeRemote(id);
    const snapshot = msg.trains ?? {};
    for (const [id, pose] of Object.entries(snapshot)) {
      if (id === sync.clientId) continue;
      upsertRemote(id, pose);
    }
    if (!Object.keys(snapshot).length && msg.train?.from) {
      if (msg.train.from !== sync.clientId) upsertRemote(msg.train.from, msg.train);
    }
  },
  onSwitchSet: (msg) => {
    setSwitch(network, msg.switchId, msg.position);
    refreshSwitchUi();
  },
  onTrainPose: (msg) => {
    if (msg.from === sync.clientId) return;
    upsertRemote(msg.from, msg);
  },
  onTrainLeave: (msg) => {
    removeRemote(msg.clientId);
  },
});
sync.connect();
updateSyncHud(hud, sync.status);

const keys = new Set<string>();
window.addEventListener("keydown", (e) => {
  keys.add(e.code);
  if (e.code === "KeyC") {
    cameraMode = cameraMode === "chase" ? "cab" : "chase";
  } else if (e.code === "KeyR") {
    respawn();
  } else if (e.code === "BracketLeft") {
    focusedSwitchId = cycleFocus(nearby, focusedSwitchId, -1);
    refreshSwitchUi();
  } else if (e.code === "BracketRight") {
    focusedSwitchId = cycleFocus(nearby, focusedSwitchId, 1);
    refreshSwitchUi();
  } else if (e.code === "Enter") {
    throwLocal(focusedSwitchId);
  } else if (e.code === "Tab") {
    e.preventDefault();
    focusedSwitchId = focusNearest(network, train);
    refreshSwitchUi();
  } else if (e.code === "KeyF") {
    // focus nearest switch that gates a transfer ahead
    focusedSwitchId = focusNearest(network, train);
    refreshSwitchUi();
  }
});
window.addEventListener("keyup", (e) => keys.delete(e.code));

btnRespawn.addEventListener("click", () => respawn());
spawnSelect.addEventListener("change", () => respawn());

function respawn() {
  const id = spawnSelect.value || defaultSpawn;
  train = createTrain(network, id);
  focusedSwitchId = null;
  refreshSwitchUi();
}

function refreshSwitchUi() {
  nearby = nearbySwitches(network, train);
  if (focusedSwitchId && !nearby.some((s) => s.id === focusedSwitchId)) {
    focusedSwitchId = nearby[0]?.id ?? focusNearest(network, train);
  }
  syncSwitchMarkerColors(switchMeshes, network, focusedSwitchId);
}

refreshSwitchUi();

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
canvas.addEventListener("pointerdown", (e) => {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, drive.camera);
  const hits = raycaster.intersectObjects(switchGroup.children, false);
  if (hits[0]?.object.userData.switchId) {
    focusedSwitchId = hits[0].object.userData.switchId as string;
    throwLocal(focusedSwitchId);
  }
});

function throttleFromKeys(): number {
  let t = 0;
  if (keys.has("KeyW") || keys.has("ArrowUp")) t += 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) t -= 1;
  if (keys.has("Space")) t = -1;
  return t;
}

window.addEventListener("resize", () => resizeDriveScene(drive, canvas));
resizeDriveScene(drive, canvas);

let last = performance.now();
let uiAcc = 0;
let poseAcc = 0;

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  train = { ...train, throttle: throttleFromKeys() };
  train = stepTrain(train, network, dt);

  poseAcc += dt;
  if (poseAcc >= 1 / TRAIN_POSE_HZ) {
    poseAcc = 0;
    sync.sendTrainPose({
      trackId: train.trackId,
      chainage: train.chainage,
      speed: train.speed,
      throttle: train.throttle,
    });
  }

  // Soften tip-hop yaw; still snappy for normal curvature.
  const orientSmooth = 1 - Math.exp(-dt * 14);

  const track = network.tracks[train.trackId];
  if (track) {
    const pose = track.poseAt(train.chainage);
    const travelDir = travelDirFromSpeed(
      train.speed,
      train.throttle,
      trainMesh.userData.lastTravelDir === -1 ? -1 : 1,
    );
    trainMesh.userData.lastTravelDir = travelDir;
    const lookS = Math.min(
      track.sMax,
      Math.max(track.sMin, train.chainage + travelDir * 8),
    );
    syncTrainMesh(
      trainMesh,
      pose,
      track.poseAt(lookS),
      travelDir,
      orientSmooth,
    );
  }

  syncRemoteMeshes(now, orientSmooth);

  const snapCam = !cameraBootstrapped;
  updateDriveCamera(drive.camera, trainMesh, cameraMode, snapCam);
  if (snapCam) cameraBootstrapped = true;

  uiAcc += dt;
  if (uiAcc > 0.2) {
    uiAcc = 0;
    nearby = nearbySwitches(network, train);
    syncSwitchMarkerColors(switchMeshes, network, focusedSwitchId);
    updateHud(hud, network, train, cameraMode, focusedSwitchId);
    if (remotes.size > 0) {
      const base = sync.status.connected
        ? sync.status.peerCount > 1
          ? `linked · ${sync.status.peerCount}`
          : `online · ${sync.status.peerCount}`
        : "offline";
      hud.sync.textContent = `${base} · ${remotes.size} train${remotes.size === 1 ? "" : "s"}`;
    }
  }

  drive.renderer.render(drive.scene, drive.camera);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error("[tml-drive-3d] boot failed", err);
});
