import prebuilt from "@tml-network-json";
import {
  hydrateTrackNetwork,
  type SerializedTrackNetwork,
} from "../network/serializeNetwork";
import type { TmlRuntime } from "./tmlRuntime";

/** Fast boot from prebuilt network JSON (still proprietary — private dist only). */
export function loadPrebuiltRuntime(): TmlRuntime {
  const raw = prebuilt as SerializedTrackNetwork;
  const network = hydrateTrackNetwork(raw);
  return {
    mode: "prebuilt",
    network,
    notes: [
      `Loaded prebuilt network (${raw.builtAt}, sampleStep=${raw.sampleStep})`,
    ],
  };
}
