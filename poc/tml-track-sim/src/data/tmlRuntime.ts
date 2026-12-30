import type { ControlPoint, NamedAlignment, PointType } from "./types";
import type { TrackNetwork } from "../network/trackNetwork";

export type TmlDataMode = "live" | "prebuilt" | "stub";

export interface TmlRuntime {
  mode: TmlDataMode;
  network: TrackNetwork;
  /** Present only for live CSV boots (full sheet inspector). */
  alignments?: NamedAlignment[];
  notes: string[];
}

export function resolveTmlDataMode(): TmlDataMode {
  const v = (import.meta.env.VITE_TML_DATA ?? "").toLowerCase();
  if (v === "live" || v === "prebuilt" || v === "stub") return v;
  if (import.meta.env.PROD) return "prebuilt";
  return "live";
}

/**
 * Load network for the compile-time data mode.
 * Branches use `import.meta.env.VITE_TML_DATA` literally so Rollup drops
 * unused loaders (CSV must not appear in public dist).
 */
export async function loadTmlRuntime(): Promise<TmlRuntime> {
  if (import.meta.env.VITE_TML_DATA === "stub") {
    const { loadStubRuntime } = await import("./loadStub");
    return loadStubRuntime();
  }
  if (import.meta.env.VITE_TML_DATA === "prebuilt") {
    const { loadPrebuiltRuntime } = await import("./loadPrebuilt");
    return loadPrebuiltRuntime();
  }
  // live (default for `vite` / `vite --mode development`)
  const { loadLiveRuntime } = await import("./loadLive");
  return loadLiveRuntime();
}

/** Control points for the 2D inspector when sheet alignments are unavailable. */
export function controlPointsFromNetwork(
  network: TrackNetwork,
): Record<string, ControlPoint[]> {
  const out: Record<string, ControlPoint[]> = {};
  for (const id of network.trackOrder) {
    const t = network.tracks[id];
    if (!t) continue;
    out[id] = t.controlLocal.map((p) => ({
      type: p.type as PointType,
      chainage: p.chainage,
      easting: network.originEasting + p.x,
      northing: network.originNorthing + p.y,
      rawChainage: p.rawChainage,
      chainagePrefix: p.chainagePrefix,
      note: p.note,
    }));
  }
  return out;
}
