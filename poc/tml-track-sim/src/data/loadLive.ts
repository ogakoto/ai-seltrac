import csvText from "./tml_alignment.csv?raw";
import vaCsvText from "./tml_vertical_alignment.csv?raw";
import { prepareTmlAlignments } from "./prepareTmlAlignments";
import {
  applyVerticalElevationToNetwork,
  profilesFromVerticalCsv,
} from "./applyVerticalElevation";
import { buildTrackNetwork } from "../network/trackNetwork";
import type { TmlRuntime } from "./tmlRuntime";

/** Dev / analysis boot: rebuild from proprietary CSV (never use in public dist). */
export function loadLiveRuntime(): TmlRuntime {
  const prepared = prepareTmlAlignments(csvText);
  let network = buildTrackNetwork(prepared.alignments, 2);
  const profiles = profilesFromVerticalCsv(vaCsvText);
  network = applyVerticalElevationToNetwork(network, profiles);
  return {
    mode: "live",
    network,
    alignments: prepared.alignments,
    notes: [
      ...prepared.notes,
      prepared.reversed.length
        ? `reversed ${prepared.reversed.length} non-mainline alignment(s) to TML chainage sense`
        : "",
      profiles.size
        ? `vertical alignment on ${[...profiles.keys()].join(", ")}`
        : "",
    ].filter(Boolean),
  };
}
