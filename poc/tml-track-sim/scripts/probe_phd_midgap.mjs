import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { nearestOnTrack } from "../src/network/trackNetwork.ts";

const { alignments } = normalizeNonMainlineToMainSense(
  parseAlignmentCsv(
    readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
  ),
);
const o = {
  easting: alignments.find((a) => a.name === "TML_Down").points[0].easting,
  northing: alignments.find((a) => a.name === "TML_Down").points[0].northing,
};
function m(n) {
  return buildAlignment(n, alignments.find((x) => x.name === n).points, 2, o);
}
function midGap(aN, bN, s0, s1, step = 100) {
  const a = m(aN);
  const b = m(bN);
  console.log(`${aN} vs ${bN}`);
  for (let s = s0; s <= s1; s += step) {
    const p = a.poseAt(s);
    const n = nearestOnTrack(b, p.x, p.y);
    console.log(`  s=${s.toFixed(0)} sep=${n.dist.toFixed(2)} onB@${n.s.toFixed(0)}`);
  }
}
midGap("PHD_E1_E3", "SPHD_E05", 1300, 2000, 100);
midGap("PHD_M2", "SPHD_M02", 1140, 1340, 40);
midGap("PHD_M1", "SPHD_M01", 1600, 1780, 40);
