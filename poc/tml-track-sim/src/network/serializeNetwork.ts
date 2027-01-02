import {
  hydrateAlignment,
  type AlignmentData,
  type AlignmentModel,
} from "../geometry/alignment";
import type {
  SwitchDef,
  SwitchPosition,
  TrackNetwork,
  Transfer,
} from "./trackNetwork";

export const TML_NETWORK_FORMAT = "tml-track-network/v1" as const;

/** JSON-safe network snapshot (no methods). Proprietary when built from TML CSV. */
export interface SerializedTrackNetwork {
  format: typeof TML_NETWORK_FORMAT;
  builtAt: string;
  sampleStep: number;
  originEasting: number;
  originNorthing: number;
  trackOrder: string[];
  tracks: Record<string, AlignmentData>;
  switches: SwitchDef[];
  transfers: Transfer[];
  positions: Record<string, SwitchPosition>;
  warnings: string[];
}

export function serializeTrackNetwork(
  network: TrackNetwork,
  sampleStep: number,
): SerializedTrackNetwork {
  const tracks: Record<string, AlignmentData> = {};
  for (const id of network.trackOrder) {
    const t = network.tracks[id];
    if (!t) continue;
    tracks[id] = {
      name: t.name,
      originEasting: t.originEasting,
      originNorthing: t.originNorthing,
      sMin: t.sMin,
      sMax: t.sMax,
      elements: t.elements,
      samples: t.samples,
      controlLocal: t.controlLocal,
      residuals: t.residuals,
      elevKnots: t.elevKnots,
      vaElements: t.vaElements,
      cantKnots: t.cantKnots,
    };
  }
  return {
    format: TML_NETWORK_FORMAT,
    builtAt: new Date().toISOString(),
    sampleStep,
    originEasting: network.originEasting,
    originNorthing: network.originNorthing,
    trackOrder: [...network.trackOrder],
    tracks,
    switches: network.switches.map((s) => ({ ...s })),
    transfers: network.transfers.map((t) => ({ ...t })),
    positions: { ...network.positions },
    warnings: [...network.warnings],
  };
}

export function hydrateTrackNetwork(
  data: SerializedTrackNetwork,
): TrackNetwork {
  if (data.format !== TML_NETWORK_FORMAT) {
    throw new Error(`Unsupported network format: ${String(data.format)}`);
  }
  const tracks: Record<string, AlignmentModel> = {};
  for (const id of data.trackOrder) {
    const raw = data.tracks[id];
    if (!raw) continue;
    tracks[id] = hydrateAlignment(raw);
  }
  return {
    originEasting: data.originEasting,
    originNorthing: data.originNorthing,
    tracks,
    trackOrder: [...data.trackOrder],
    switches: data.switches.map((s) => ({ ...s })),
    transfers: data.transfers.map((t) => ({ ...t })),
    positions: { ...data.positions },
    warnings: [...data.warnings],
  };
}
