import type {
  SwitchDef,
  SwitchPosition,
  TrackNetwork,
} from "@tml/network/trackNetwork";
import { nearestSwitch, toggleSwitch } from "@tml/network/trackNetwork";
import type { TrainState } from "@tml/sim/train";

export function nearbySwitches(
  network: TrackNetwork,
  train: TrainState,
  maxDistM = 120,
  limit = 12,
): SwitchDef[] {
  const pose = network.tracks[train.trackId]?.poseAt(train.chainage);
  if (!pose) return [];
  return network.switches
    .map((sw) => {
      const d = Math.hypot(sw.x - pose.x, sw.y - pose.y);
      return { sw, d };
    })
    .filter((x) => x.d <= maxDistM)
    .sort((a, b) => a.d - b.d)
    .slice(0, limit)
    .map((x) => x.sw);
}

export function renderSwitchList(
  listEl: HTMLElement,
  network: TrackNetwork,
  switches: SwitchDef[],
  focusedId: string | null,
  onSelect: (id: string) => void,
) {
  listEl.innerHTML = "";
  if (!switches.length) {
    const empty = document.createElement("li");
    empty.textContent = "No switches nearby";
    empty.style.cursor = "default";
    listEl.appendChild(empty);
    return;
  }
  for (const sw of switches) {
    const pos = network.positions[sw.id] ?? "normal";
    const li = document.createElement("li");
    if (sw.id === focusedId) li.classList.add("focused");
    if (pos === "reverse") li.classList.add("reverse");
    li.innerHTML = `<div class="sw-name">${escapeHtml(sw.name)}</div><div class="sw-meta">${escapeHtml(sw.id)} · ${pos} · on ${escapeHtml(sw.trackId)}</div>`;
    li.addEventListener("click", () => onSelect(sw.id));
    listEl.appendChild(li);
  }
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function cycleFocus(
  switches: SwitchDef[],
  focusedId: string | null,
  delta: number,
): string | null {
  if (!switches.length) return null;
  const idx = focusedId
    ? switches.findIndex((s) => s.id === focusedId)
    : -1;
  const next = (idx + delta + switches.length * 10) % switches.length;
  return switches[next]?.id ?? null;
}

export function focusNearest(
  network: TrackNetwork,
  train: TrainState,
): string | null {
  return nearestSwitch(network, train.trackId, train.chainage, 120)?.id ?? null;
}

export function throwFocused(
  network: TrackNetwork,
  focusedId: string | null,
): { switchId: string; position: SwitchPosition } | null {
  if (!focusedId) return null;
  const position = toggleSwitch(network, focusedId);
  return { switchId: focusedId, position };
}
