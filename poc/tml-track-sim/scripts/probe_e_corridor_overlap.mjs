import { readFileSync } from "node:fs";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { nearestOnTrack } from "../src/network/trackNetwork.ts";

const { alignments } = prepareTmlAlignments(
  readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
);
const names = alignments
  .map((a) => a.name)
  .filter((n) => /E1_E3|E05|E03|COMB_|SPHD_E|PHD_E|P4A/i.test(n))
  .sort();
console.log("E/P4A-ish tracks:", names.join(", "));

const o = {
  easting: alignments.find((a) => a.name === "TML_Down").points[0].easting,
  northing: alignments.find((a) => a.name === "TML_Down").points[0].northing,
};
function m(n) {
  const a = alignments.find((x) => x.name === n);
  if (!a) return null;
  return buildAlignment(n, a.points, 2, o);
}
function absDh(a, b) {
  let d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  d = (Math.abs(d) * 180) / Math.PI;
  return Math.min(d, Math.abs(180 - d));
}
function scan(aN, bN) {
  const a = m(aN);
  const b = m(bN);
  if (!a || !b) {
    console.log(aN, "or", bN, "missing");
    return;
  }
  let on = 0;
  let near = 0;
  let far = 0;
  let maxNear = 0;
  let sumNear = 0;
  for (let s = a.sMin; s <= a.sMax; s += 5) {
    const p = a.poseAt(s);
    const n = nearestOnTrack(b, p.x, p.y);
    const dH = absDh(p.heading, b.poseAt(n.s).heading);
    if (n.dist <= 0.75 && dH <= 5) on++;
    else if (n.dist <= 12 && dH <= 15) {
      near++;
      maxNear = Math.max(maxNear, n.dist);
      sumNear += n.dist;
    } else far++;
  }
  console.log(
    `${aN} vs ${bN}: coincident≈${on * 5}m realign(≤12m)≈${near * 5}m meanOff=${near ? (sumNear / near).toFixed(2) : "-"} maxOff=${maxNear.toFixed(2)} far≈${far * 5}m`,
  );
}
scan("PHD_E1_E3", "SPHD_E05");
scan("PHD_E1_E3", "SPHD_E03");
scan("SPHD_P4A", "PHD_P4A");
scan("COMB_PHD_M2", "COMB_PHD_W11");
scan("COMB_PHD_M2", "COMB_PHD_W12");
scan("COMB_PHD_M2", "COMB_PHD_M1");
