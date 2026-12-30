import { createStubTrackNetwork } from "./stubNetwork";
import type { TmlRuntime } from "./tmlRuntime";

/** Public redistributable boot — no real TML coordinates. */
export function loadStubRuntime(): TmlRuntime {
  return {
    mode: "stub",
    network: createStubTrackNetwork(),
    notes: ["Loaded public stub network (no proprietary alignment data)"],
  };
}
