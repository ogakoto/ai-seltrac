/**
 * Detail PHD_E1_E3 vs SPHD_E05 / SPHD_E03 and M2 vs SPHD_M02 overlays.
 */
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
const origin = {
  easting: alignments.find((a) => a.name === "TML_Down").points[0].easting,
  northing: alignments.find((a) => a.name === "TML_Down").points[0].northing,
};

function model(name) {
  const a = alignments.find((x) => x.name === name);
  return buildAlignment(name, a.points, 2, origin);
}

function headingDeltaDeg(a, b) {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (Math.abs(d) * 180) / Math.PI;
}

function scan(aName, bName, step = 5) {
  const a = model(aName);
  const b = model(bName);
  console.log(`\n=== ${aName} (len ${(a.sMax - a.sMin).toFixed(0)}) vs ${bName} (len ${(b.sMax - b.sMin).toFixed(0)}) ===`);
  let on = 0;
  let off = 0;
  const gaps = [];
  let gap = null;
  for (let s = a.sMin; s <= a.sMax; s += step) {
    const p = a.poseAt(s);
    const n = nearestOnTrack(b, p.x, p.y);
    const hp = b.poseAt(n.s);
    const dH = Math.min(
      headingDeltaDeg(p.heading, hp.heading),
      Math.abs(180 - headingDeltaDeg(p.heading, hp.heading)),
    );
    const hit = n.dist <= 0.75 && dH <= 5;
    if (hit) {
      on++;
      if (gap) {
        gaps.push(gap);
        gap = null;
      }
    } else {
      off++;
      if (!gap) gap = { s0: s, s1: s, maxSep: n.dist };
      else {
        gap.s1 = s;
        gap.maxSep = Math.max(gap.maxSep, n.dist);
      }
    }
  }
  if (gap) gaps.push(gap);
  console.log(`  on=${on * step}m off≈${off * step}m`);
  console.log(
    "  OFF runs (where A leaves B):",
    gaps
      .filter((g) => g.s1 - g.s0 >= 10)
      .map((g) => `${g.s0.toFixed(0)}..${g.s1.toFixed(0)} (maxSep ${g.maxSep.toFixed(2)})`)
      .join("; ") || "(none ≥10m)",
  );
}

const pairs = [
  ["PHD_E1_E3", "SPHD_E05"],
  ["PHD_E1_E3", "SPHD_E03"],
  ["SPHD_E05", "PHD_E1_E3"],
  ["SPHD_E05", "SPHD_E03"],
  ["PHD_M2", "SPHD_M02"],
  ["SPHD_M02", "PHD_M2"],
  ["PHD_M1", "SPHD_M01"],
  ["PHD_P4A", "SPHD_P4A"],
  ["PHD_W11", "SPHD_W11"],
  ["PHD_W12", "SPHD_W12"],
  ["PHD_E1_E3", "PHD_E3A"],
  ["PHD_E1_E3", "PHD_E3B"],
  ["PHD_E1_E3", "PHD_E5T"],
  ["SPHD_E05", "SPHD_E05-TP"],
  ["SPHD_E05", "PHD_E5T"],
];

for (const [a, b] of pairs) scan(a, b);

// Which SPHD_E* lie mostly on SPHD_E05 or PHD_E1_E3?
console.log("\n=== SPHD_E* body on SPHD_E05 / PHD_E1_E3 ===");
const hosts = ["SPHD_E05", "PHD_E1_E3"];
const es = alignments
  .map((a) => a.name)
  .filter((n) => /^SPHD_E\d/i.test(n) && n !== "SPHD_E05" && n !== "SPHD_E05-TP");
for (const name of es.sort()) {
  const m = model(name);
  for (const h of hosts) {
    const host = model(h);
    let on = 0;
    let tot = 0;
    for (let s = m.sMin; s <= m.sMax; s += 5) {
      tot++;
      const p = m.poseAt(s);
      const n = nearestOnTrack(host, p.x, p.y);
      if (n.dist <= 0.75) on++;
    }
    const pct = (100 * on) / tot;
    if (pct >= 20) {
      console.log(`  ${name} on ${h}: ${pct.toFixed(0)}% (${(on * 5).toFixed(0)}m of ~${(m.sMax - m.sMin).toFixed(0)}m)`);
    }
  }
}
