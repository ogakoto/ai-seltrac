/**
 * Simulate trimming TMC_TT_XOVER_3 start to TT2 PC@92238.20 seam.
 */
import { readFileSync } from "node:fs";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import {
  buildAlignment,
  truncateAlignmentStart,
} from "../src/geometry/alignment.ts";
import { nearestOnTrack } from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const { alignments } = prepareTmlAlignments(
  readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
);
const origin = {
  easting: alignments.find((a) => a.name === "TML_Down").points[0].easting,
  northing: alignments.find((a) => a.name === "TML_Down").points[0].northing,
};

const rawX = alignments.find((a) => a.name === "TMC_TT_XOVER_3");
const tt2 = buildAlignment(
  "TMC_TT2",
  alignments.find((a) => a.name === "TMC_TT2").points,
  0.5,
  origin,
);
const tt1 = buildAlignment(
  "TMC_TT1",
  alignments.find((a) => a.name === "TMC_TT1").points,
  0.5,
  origin,
);
const x0 = buildAlignment("TMC_TT_XOVER_3", rawX.points, 0.5, origin);

const pc = tt2.controlLocal.find((c) => Math.abs(c.chainage - 92238.2) < 0.05);
const near = nearestOnTrack(x0, pc.x, pc.y);
const trimS = near.s;

function absDh(a, b) {
  let d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  d = (Math.abs(d) * 180) / Math.PI;
  return Math.min(d, Math.abs(180 - d));
}

console.log("=== proposed trim ===");
console.log(
  `Seat on TT2 ${pc.type}@${pc.chainage.toFixed(2)}; XOVER trimS=${trimS.toFixed(3)}`,
);
console.log(
  `Drop start stub: ${trimS.toFixed(2)} m (POB@0 → seam); keep ${(x0.sMax - trimS).toFixed(2)} m to PT@${x0.sMax.toFixed(2)}`,
);

const trimmed = truncateAlignmentStart(x0, trimS);
console.log(
  `\nAfter truncate: s=${trimmed.sMin.toFixed(3)}..${trimmed.sMax.toFixed(3)} len=${(trimmed.sMax - trimmed.sMin).toFixed(2)}`,
);
console.log(
  "controls:",
  trimmed.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "),
);

const tip = trimmed.poseAt(trimmed.sMin);
const tipCtrl = trimmed.controlLocal[0];
const hostPose = tt2.poseAt(pc.chainage);
console.log("\n=== new start vs TT2 PC ===");
console.log(
  `tip ${tipCtrl.type}@${tipCtrl.chainage.toFixed(2)} sep=${hypot(tip.x - hostPose.x, tip.y - hostPose.y).toFixed(4)} dH=${absDh(tip.heading, hostPose.heading).toFixed(3)}°`,
);
console.log(
  `vs PC XY: ${hypot(tip.x - pc.x, tip.y - pc.y).toFixed(4)} (PC sheet vs tip)`,
);

// Remaining overlap with TT2
let on = 0;
let tot = 0;
let maxSepOnPath = 0;
for (let s = trimmed.sMin; s <= trimmed.sMax; s += 1) {
  tot++;
  const p = trimmed.poseAt(s);
  const n = nearestOnTrack(tt2, p.x, p.y);
  const dH = absDh(p.heading, tt2.poseAt(n.s).heading);
  if (n.dist <= 0.5 && dH <= 1) on++;
  if (s < trimmed.sMin + 20) maxSepOnPath = Math.max(maxSepOnPath, n.dist);
}
console.log("\n=== remaining body on TT2 ===");
console.log(
  `coincident samples ≈${on} m of ${tot} m span (${((100 * on) / tot).toFixed(0)}%)`,
);
console.log(`max sep in first 20 m after tip: ${maxSepOnPath.toFixed(3)} m`);

// End still on TT1?
const end = trimmed.poseAt(trimmed.sMax);
const n1 = nearestOnTrack(tt1, end.x, end.y);
console.log("\n=== end vs TT1 (unchanged) ===");
console.log(
  `sep=${n1.dist.toFixed(4)} at TT1@${n1.s.toFixed(2)} dH=${absDh(end.heading, tt1.poseAt(n1.s).heading).toFixed(3)}°`,
);

// Curve start: PC@104 still present?
const pcX = trimmed.controlLocal.find((c) => c.type === "PC");
console.log("\n=== diverge geometry kept ===");
console.log(
  pcX
    ? `PC@${pcX.chainage.toFixed(2)} is ${(pcX.chainage - trimmed.sMin).toFixed(1)} m after new tip (curve still on via)`
    : "no PC left",
);

// Compare switch seat: today vs proposed
console.log("\n=== switch seating ===");
console.log(
  "Today:  tmc_tt_xover_3_start on TT2 PT@92194 (POB) — ~44 m before this PC",
);
console.log(
  `Proposed: start on TT2 PC@92238 — coincides with sheet control; drops ~${trimS.toFixed(0)} m virtual tangent`,
);
console.log(
  "Note: leave-from-TT2 is still ~X@52.5 (~9 m after new tip), so a short lead remains on TT2 before the curve pulls away.",
);

// Residuals
const maxR = Math.max(0, ...trimmed.residuals.map((r) => r.dist || 0));
console.log(
  `\nmax reconstruction residual after trim: ${Number.isFinite(maxR) ? maxR.toFixed(4) : "n/a"} m`,
);
