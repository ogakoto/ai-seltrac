/**
 * Is TMC_TT2 PC@92238.20 coincident + tangent with TMC_TT_XOVER_3?
 */
import { readFileSync } from "node:fs";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { nearestOnTrack } from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const { alignments } = prepareTmlAlignments(
  readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
);
const origin = {
  easting: alignments.find((a) => a.name === "TML_Down").points[0].easting,
  northing: alignments.find((a) => a.name === "TML_Down").points[0].northing,
};

const tt2 = buildAlignment(
  "TMC_TT2",
  alignments.find((a) => a.name === "TMC_TT2").points,
  0.5,
  origin,
);
const x3 = buildAlignment(
  "TMC_TT_XOVER_3",
  alignments.find((a) => a.name === "TMC_TT_XOVER_3").points,
  0.5,
  origin,
);

function headingDeltaDeg(a, b) {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (d * 180) / Math.PI;
}

const pc = tt2.controlLocal.find((c) => Math.abs(c.chainage - 92238.2) < 0.05);
if (!pc) {
  console.log(
    "PC not found; nearby:",
    tt2.controlLocal
      .filter((c) => c.chainage > 92200 && c.chainage < 92280)
      .map((c) => `${c.type}@${c.chainage.toFixed(2)}`)
      .join(", "),
  );
  process.exit(1);
}

const hostPose = tt2.poseAt(pc.chainage);
const near = nearestOnTrack(x3, pc.x, pc.y);
const xPose = x3.poseAt(near.s);
const dH = headingDeltaDeg(hostPose.heading, xPose.heading);
const dHabs = Math.min(Math.abs(dH), Math.abs(180 - Math.abs(dH)));
const xy = hypot(pc.x - xPose.x, pc.y - xPose.y);

console.log(`TT2 ${pc.type}@${pc.chainage.toFixed(2)}`);
console.log(
  `  host H=${((hostPose.heading * 180) / Math.PI).toFixed(3)}°`,
);
console.log(
  `nearest on XOVER_3: s=${near.s.toFixed(3)} sep(nearestOnTrack)=${near.dist.toFixed(4)}m`,
);
console.log(
  `  XOVER H=${((xPose.heading * 180) / Math.PI).toFixed(3)}°`,
);
console.log(`  XY to XOVER pose: ${xy.toFixed(4)}m`);
console.log(`  dH (signed)=${dH.toFixed(3)}°  |dH|_parallel=${dHabs.toFixed(3)}°`);
console.log(
  `  tangent? ${near.dist <= 0.05 && dHabs <= 0.5 ? "YES (≤5cm, ≤0.5°)" : near.dist <= 0.5 && dHabs <= 1 ? "NEAR (≤0.5m, ≤1°)" : "NO"}`,
);

// Also: is this PC inside the on-host span of XOVER?
console.log("\n=== context along XOVER vs TT2 ===");
for (const s of [40, 44, near.s, 50, 52.5, 55]) {
  if (s < x3.sMin || s > x3.sMax) continue;
  const p = x3.poseAt(s);
  const n = nearestOnTrack(tt2, p.x, p.y);
  const hp = tt2.poseAt(n.s);
  const dh = Math.abs(headingDeltaDeg(p.heading, hp.heading));
  const dhp = Math.min(dh, Math.abs(180 - dh));
  console.log(
    `  X@${s.toFixed(2)} → TT2@${n.s.toFixed(2)} sep=${n.dist.toFixed(3)} dH=${dhp.toFixed(2)}° ${Math.abs(n.s - pc.chainage) < 0.5 ? "<-- near PC" : ""}`,
  );
}

// Sheet: TT2 controls around PC
console.log("\nTT2 controls around PC:");
for (const c of tt2.controlLocal.filter(
  (c) => c.chainage >= 92190 && c.chainage <= 92280,
)) {
  const n = nearestOnTrack(x3, c.x, c.y);
  const xp = x3.poseAt(n.s);
  const dh = Math.abs(headingDeltaDeg(tt2.poseAt(c.chainage).heading, xp.heading));
  console.log(
    `  ${c.type}@${c.chainage.toFixed(2)} → X@${n.s.toFixed(2)} sep=${n.dist.toFixed(3)} dH=${Math.min(dh, Math.abs(180 - dh)).toFixed(2)}°`,
  );
}
