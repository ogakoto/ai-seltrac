/**
 * Probe SPHD_* (new) vs PHD_* (old) for combine stitching.
 */
import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { nearestOnTrack } from "../src/network/trackNetwork.ts";

const PAIRS = [
  ["SPHD_W11", "PHD_W11"],
  ["SPHD_W12", "PHD_W12"],
  ["SPHD_M01", "PHD_M1"],
  ["SPHD_M02", "PHD_M2"], // context — may combine too
];

const { alignments } = normalizeNonMainlineToMainSense(
  parseAlignmentCsv(
    readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
  ),
);
const origin = {
  easting: alignments.find((a) => a.name === "TML_Down").points[0].easting,
  northing: alignments.find((a) => a.name === "TML_Down").points[0].northing,
};

function headingDeltaDeg(a, b) {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return Math.min(Math.abs(d), Math.abs(180 - (Math.abs(d) * 180) / Math.PI));
}
// fix - use proper
function absDh(a, b) {
  let d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  d = (Math.abs(d) * 180) / Math.PI;
  return Math.min(d, Math.abs(180 - d));
}

for (const [neu, old] of PAIRS) {
  const aN = alignments.find((x) => x.name === neu);
  const aO = alignments.find((x) => x.name === old);
  if (!aN || !aO) {
    console.log("MISSING", neu, old);
    continue;
  }
  const n = buildAlignment(neu, aN.points, 2, origin);
  const o = buildAlignment(old, aO.points, 2, origin);
  console.log(`\n=== ${neu} (new) ↔ ${old} (old) ===`);
  console.log(
    `  new ${n.sMin.toFixed(2)}..${n.sMax.toFixed(2)} len=${(n.sMax - n.sMin).toFixed(1)}`,
  );
  console.log(
    `  old ${o.sMin.toFixed(2)}..${o.sMax.toFixed(2)} len=${(o.sMax - o.sMin).toFixed(1)}`,
  );
  console.log(
    "  new ctrls",
    n.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "),
  );
  console.log(
    "  old ctrls",
    o.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "),
  );

  // tip of new on old?
  const tip = n.poseAt(n.sMax);
  const nt = nearestOnTrack(o, tip.x, tip.y);
  console.log(
    `  new end → old: sep=${nt.dist.toFixed(3)} at old@${nt.s.toFixed(2)} dH=${absDh(tip.heading, o.poseAt(nt.s).heading).toFixed(2)}`,
  );
  const tip0 = n.poseAt(n.sMin);
  const ns = nearestOnTrack(o, tip0.x, tip0.y);
  console.log(
    `  new start → old: sep=${ns.dist.toFixed(3)} at old@${ns.s.toFixed(2)}`,
  );

  // classify old stations
  let mode = null;
  const segs = [];
  for (let s = o.sMin; s <= o.sMax; s += 2) {
    const p = o.poseAt(s);
    const near = nearestOnTrack(n, p.x, p.y);
    const dH = absDh(p.heading, n.poseAt(near.s).heading);
    let kind = "exclusive";
    if (near.dist <= 0.75 && dH <= 5) kind = "coincident";
    else if (near.dist <= 12 && dH <= 15) kind = "realigned";
    if (!mode || mode.kind !== kind) {
      if (mode) segs.push(mode);
      mode = { kind, s0: s, s1: s, maxSep: near.dist };
    } else {
      mode.s1 = s;
      mode.maxSep = Math.max(mode.maxSep, near.dist);
    }
  }
  if (mode) segs.push(mode);
  for (const g of segs) {
    if (g.s1 - g.s0 < 2) continue;
    console.log(
      `  old ${g.kind.padEnd(12)} ${g.s0.toFixed(0)}..${g.s1.toFixed(0)} (${(g.s1 - g.s0).toFixed(0)}m) maxSep=${g.maxSep.toFixed(2)}`,
    );
  }

  // old controls beyond new end (for stitch)
  const beyond = aO.points.filter((p) => p.chainage > n.sMax + 0.5);
  console.log(
    `  old sheet pts with ch > new.sMax: ${beyond.length}`,
    beyond.map((p) => `${p.type}@${p.chainage.toFixed(2)}`).join(", "),
  );
}
