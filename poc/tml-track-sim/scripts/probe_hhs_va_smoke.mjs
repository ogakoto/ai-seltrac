import { readFileSync } from "node:fs";
import { hydrateTrackNetwork } from "../src/network/serializeNetwork.ts";

const n = hydrateTrackNetwork(
  JSON.parse(readFileSync(new URL("../.local/tml_network.json", import.meta.url), "utf8")),
);
for (const name of [
  "HHS_Launching_Track",
  "HHS_Retreival_Track",
  "HHS_Stabling_Siding_3",
  "HHS_Stabling_Siding_1",
  "HHS_Emg_Launching_Track",
  "HHS_Inspection_Track",
]) {
  const t = n.tracks[name];
  const p0 = t.poseAt(t.sMin);
  const p1 = t.poseAt(t.sMax);
  console.log(name, {
    knots: t.elevKnots?.length,
    va: t.vaElements?.length,
    z0: Number(p0.z.toFixed(3)),
    z1: Number(p1.z.toFixed(3)),
  });
}
