/**
 * Quick elev check for TMC_TT1 / TMC_TT2 after VA apply.
 * Run: npx tsx scripts/probe_tt_va.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hydrateTrackNetwork } from "../src/network/serializeNetwork.ts";
import { nearestOnTrack } from "../src/network/trackNetwork.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const n = hydrateTrackNetwork(
  JSON.parse(readFileSync(join(root, ".local/tml_network.json"), "utf8")),
);

for (const name of ["TMC_TT1", "TMC_TT2"]) {
  const t = n.tracks[name];
  if (!t) {
    console.log(name, "MISSING");
    continue;
  }
  const mid = 0.5 * (t.sMin + t.sMax);
  const p0 = t.poseAt(t.sMin);
  const pm = t.poseAt(mid);
  const p1 = t.poseAt(t.sMax);
  console.log(name, {
    knots: t.elevKnots?.length ?? 0,
    sMin: t.sMin,
    sMax: t.sMax,
    z0: Number(p0.z?.toFixed?.(3) ?? p0.z),
    zMid: Number(pm.z?.toFixed?.(3) ?? pm.z),
    z1: Number(p1.z?.toFixed?.(3) ?? p1.z),
  });
}

const tt1 = n.tracks.TMC_TT1;
const down = n.tracks.TML_Down;
const tip = tt1.poseAt(tt1.sMax);
const near = nearestOnTrack(down, tip.x, tip.y);
const hp = down.poseAt(near.s);
console.log("TT1 POE vs nearest Down", {
  tipZ: Number(tip.z.toFixed(3)),
  downZ: Number(hp.z.toFixed(3)),
  dz: Number((tip.z - hp.z).toFixed(3)),
  planSep: Number(near.dist.toFixed(3)),
  hostS: Number(near.s.toFixed(2)),
});

const inherit = ["TMC_Permanent_Way_Siding_1", "TMC_Stabling_Track_2", "TMC_TT_XOVER_3"];
for (const name of inherit) {
  const t = n.tracks[name];
  if (!t) {
    console.log(name, "missing");
    continue;
  }
  console.log(name, {
    knots: t.elevKnots?.length ?? 0,
    z0: Number(t.poseAt(t.sMin).z.toFixed(3)),
    z1: Number(t.poseAt(t.sMax).z.toFixed(3)),
  });
}
