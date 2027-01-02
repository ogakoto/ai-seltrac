/** Exact wired transfer elev for HUH xovers. */
import { readFileSync } from "node:fs";
import { hydrateTrackNetwork } from "../src/network/serializeNetwork.ts";

const n = hydrateTrackNetwork(
  JSON.parse(
    readFileSync(new URL("../.local/tml_network.json", import.meta.url), "utf8"),
  ),
);

for (const via of ["EWL_HUH_XOVER_A", "EWL_HUH_XOVER_B", "HHS_Retreival_Track"]) {
  console.log("\n===", via, "===");
  for (const tr of n.transfers) {
    if (tr.fromTrack !== via && tr.toTrack !== via) continue;
    const a = n.tracks[tr.fromTrack].poseAt(tr.fromS);
    const b = n.tracks[tr.toTrack].poseAt(tr.toS);
    console.log(
      `  ${tr.fromTrack}@${tr.fromS.toFixed(2)} z=${a.z.toFixed(4)} ↔ ${tr.toTrack}@${tr.toS.toFixed(2)} z=${b.z.toFixed(4)} Δz=${(b.z - a.z).toFixed(4)} sw=${tr.switchId ?? "—"}`,
    );
  }
}

function z(track, s) {
  return n.tracks[track].poseAt(s).z;
}
const a0 = z("TML_Down", 102041.35);
const a1 = z("TML_Up", 102062.41);
const b0 = z("TML_Up", 102064.4);
const b1 = z("TML_Down", 102139.16);
const r1 = z("TML_Down", 102776.95);
const dsA = 48.164732;
const dsB = 48.165 - 0.000268;
console.log("\nsuggested:");
console.log({
  HUH_A: { z0: a0, z1: a1, g: ((a1 - a0) / dsA) * 100 },
  HUH_B: { z0: b0, z1: b1, g: ((b1 - b0) / dsB) * 100 },
  Retreival_POE: {
    z: r1,
    g: ((r1 - 3.237) / (981.163 - 923.6)) * 100,
  },
});
