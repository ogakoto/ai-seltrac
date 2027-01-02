import {
  formatGradeHud,
  formatRadius,
} from "@tml/geometry/alignment";
import type { TrackNetwork } from "@tml/network/trackNetwork";
import { isTransferActive } from "@tml/network/trackNetwork";
import type { TrainState } from "@tml/sim/train";
import type { CameraMode } from "../render/camera";

export interface HudEls {
  track: HTMLElement;
  chainage: HTMLElement;
  speed: HTMLElement;
  element: HTMLElement;
  radius: HTMLElement;
  vaElement: HTMLElement;
  elev: HTMLElement;
  grade: HTMLElement;
  cant: HTMLElement;
  camera: HTMLElement;
  transfer: HTMLElement;
  switchEl: HTMLElement;
  sync: HTMLElement;
}

export function bindHud(): HudEls {
  return {
    track: document.querySelector("#hud-track")!,
    chainage: document.querySelector("#hud-chainage")!,
    speed: document.querySelector("#hud-speed")!,
    element: document.querySelector("#hud-element")!,
    radius: document.querySelector("#hud-radius")!,
    vaElement: document.querySelector("#hud-va-element")!,
    elev: document.querySelector("#hud-elev")!,
    grade: document.querySelector("#hud-grade")!,
    cant: document.querySelector("#hud-cant")!,
    camera: document.querySelector("#hud-camera")!,
    transfer: document.querySelector("#hud-transfer")!,
    switchEl: document.querySelector("#hud-switch")!,
    sync: document.querySelector("#hud-sync")!,
  };
}

export function updateSyncHud(
  els: HudEls,
  status: { connected: boolean; peerCount: number },
): void {
  const linked = status.connected && status.peerCount > 1;
  els.sync.dataset.state = !status.connected
    ? "offline"
    : linked
      ? "linked"
      : "online";
  els.sync.textContent = !status.connected
    ? "offline"
    : linked
      ? `linked · ${status.peerCount}`
      : `online · ${status.peerCount}`;
}

function nextTransferHint(
  network: TrackNetwork,
  train: TrainState,
): string {
  const track = network.tracks[train.trackId];
  if (!track) return "—";
  const dir: 1 | -1 = train.speed >= 0 ? 1 : -1;
  const ahead = network.transfers
    .filter(
      (t) =>
        t.fromTrack === train.trackId &&
        t.fromDir === dir &&
        isTransferActive(network, t),
    )
    .map((t) => ({
      t,
      dist: dir > 0 ? t.fromS - train.chainage : train.chainage - t.fromS,
    }))
    .filter((x) => x.dist >= -1 && x.dist < 400)
    .sort((a, b) => a.dist - b.dist);
  if (!ahead.length) return "—";
  const best = ahead[0];
  const via = best.t.switchId
    ? ` [${network.positions[best.t.switchId] ?? "normal"}]`
    : "";
  return `${best.t.toTrack} in ${best.dist.toFixed(0)} m${via}`;
}

export function updateHud(
  els: HudEls,
  network: TrackNetwork,
  train: TrainState,
  cameraMode: CameraMode,
  focusedSwitchId: string | null,
) {
  const track = network.tracks[train.trackId];
  els.track.textContent = train.trackId;
  els.chainage.textContent = track
    ? train.chainage.toFixed(2)
    : "—";
  els.speed.textContent = `${((Math.abs(train.speed) * 3.6)).toFixed(1)} km/h`;
  els.camera.textContent = cameraMode;

  if (track) {
    const pose = track.poseAt(train.chainage);
    els.element.textContent = pose.label;
    els.radius.textContent = formatRadius(pose.radius);
    els.vaElement.textContent = pose.vaLabel;
    els.elev.textContent =
      track.elevKnots?.length && Number.isFinite(pose.z)
        ? `${pose.z.toFixed(3)} m`
        : "—";
    els.grade.textContent = formatGradeHud(
      pose.gradePercent,
      pose.gradeFrom,
      pose.gradeTo,
    );
    const cant = pose.cantMm ?? 0;
    els.cant.textContent =
      Math.abs(cant) < 0.05 ? "0 mm" : `${cant.toFixed(0)} mm`;
  } else {
    els.element.textContent = "—";
    els.radius.textContent = "—";
    els.vaElement.textContent = "—";
    els.elev.textContent = "—";
    els.grade.textContent = "—";
    els.cant.textContent = "—";
  }

  els.transfer.textContent = nextTransferHint(network, train);

  if (focusedSwitchId) {
    const sw = network.switches.find((s) => s.id === focusedSwitchId);
    const pos = network.positions[focusedSwitchId] ?? "normal";
    els.switchEl.textContent = sw
      ? `${sw.name} · ${pos}`
      : `${focusedSwitchId} · ${pos}`;
  } else {
    els.switchEl.textContent = "—";
  }
}
