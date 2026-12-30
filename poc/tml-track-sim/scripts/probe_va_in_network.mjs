import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hydrateTrackNetwork } from "../src/network/serializeNetwork.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const n = hydrateTrackNetwork(
  JSON.parse(readFileSync(join(root, ".local/tml_network.json"), "utf8")),
);
for (const name of ["TML_Up", "TML_Down", "TMC_Stabling_Track_1"]) {
  const t = n.tracks[name];
  if (!t) {
    console.log(name, "missing");
    continue;
  }
  const mid = 0.5 * (t.sMin + t.sMax);
  const p0 = t.poseAt(t.sMin);
  const pm = t.poseAt(mid);
  const p1 = t.poseAt(t.sMax);
  console.log(name, {
    knots: t.elevKnots?.length,
    z0: p0.z,
    zMid: pm.z,
    z1: p1.z,
    pitchMid: pm.pitch,
  });
}
console.log(
  "va warnings",
  n.warnings.filter((w) => w.includes("[va]")),
);
