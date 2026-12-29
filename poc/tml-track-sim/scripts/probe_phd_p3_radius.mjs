/**
 * Probe PHD_P3 tip vs PHD_P1 and effect of flipping arc radius signs.
 */
import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { nearestOnTrack } from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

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
  return (d * 180) / Math.PI;
}

function summarize(name, aln) {
  const m = buildAlignment(name, aln.points, 2, origin);
  const maxR = Math.max(0, ...m.residuals.map((r) => r.dist));
  const arcs = aln.points
    .filter((p) => p.radius != null && Number.isFinite(p.radius) && p.radius !== 0)
    .map((p) => `${p.type}@${p.chainage.toFixed(2)} R=${p.radius}`);
  return { m, maxR, arcs };
}

const p3src = alignments.find((a) => a.name === "PHD_P3");
const p1src = alignments.find((a) => a.name === "PHD_P1");
const p4asrc = alignments.find((a) => a.name === "PHD_P4A");

console.log("=== PHD_P3 as normalized ===");
const base = summarize("PHD_P3", p3src);
console.log("controls", base.m.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "));
console.log("arc radii", base.arcs.join(" | ") || "(none)");
console.log("max residual", base.maxR.toFixed(4), "m");
console.log(
  "residuals",
  base.m.residuals
    .filter((r) => r.dist > 0.01)
    .map((r) => `${r.type}@${r.chainage.toFixed(2)} ${r.dist.toFixed(3)}m`)
    .join("; ") || "(all ≤1cm)",
);

const p1 = buildAlignment("PHD_P1", p1src.points, 2, origin);
const tip = base.m.poseAt(base.m.sMax);
const near = nearestOnTrack(p1, tip.x, tip.y);
const hp = p1.poseAt(near.s);
console.log("\n=== tip end vs PHD_P1 ===");
console.log(
  `sep=${near.dist.toFixed(4)}m  dH=${headingDeltaDeg(tip.heading, hp.heading).toFixed(3)}°  hostS=${near.s.toFixed(2)}`,
);
console.log(`tip H=${((tip.heading * 180) / Math.PI).toFixed(3)}  host H=${((hp.heading * 180) / Math.PI).toFixed(3)}`);

// Flip all non-zero radii on a copy
const flipped = {
  ...p3src,
  points: p3src.points.map((p) =>
    p.radius != null && Number.isFinite(p.radius) && p.radius !== 0
      ? { ...p, radius: -p.radius }
      : { ...p },
  ),
};
console.log("\n=== PHD_P3 with ALL radii flipped ===");
const flip = summarize("PHD_P3", flipped);
console.log("arc radii", flip.arcs.join(" | ") || "(none)");
console.log("max residual", flip.maxR.toFixed(4), "m");
console.log(
  "residuals>1cm",
  flip.m.residuals
    .filter((r) => r.dist > 0.01)
    .map((r) => `${r.type}@${r.chainage.toFixed(2)} ${r.dist.toFixed(3)}m`)
    .join("; ") || "(all ≤1cm)",
);
const tip2 = flip.m.poseAt(flip.m.sMax);
const near2 = nearestOnTrack(p1, tip2.x, tip2.y);
const hp2 = p1.poseAt(near2.s);
console.log(
  `tip vs P1: sep=${near2.dist.toFixed(4)}m  dH=${headingDeltaDeg(tip2.heading, hp2.heading).toFixed(3)}°`,
);

// Also compare start tip vs PHD_P4A (wired host)
const p4a = buildAlignment("PHD_P4A", p4asrc.points, 2, origin);
const start = base.m.poseAt(base.m.sMin);
const nStart = nearestOnTrack(p4a, start.x, start.y);
const hs = p4a.poseAt(nStart.s);
console.log("\n=== tip start vs PHD_P4A (current) ===");
console.log(
  `sep=${nStart.dist.toFixed(4)}m  dH=${headingDeltaDeg(start.heading, hs.heading).toFixed(3)}°`,
);
const start2 = flip.m.poseAt(flip.m.sMin);
const nStart2 = nearestOnTrack(p4a, start2.x, start2.y);
const hs2 = p4a.poseAt(nStart2.s);
console.log("=== tip start vs PHD_P4A (flipped) ===");
console.log(
  `sep=${nStart2.dist.toFixed(4)}m  dH=${headingDeltaDeg(start2.heading, hs2.heading).toFixed(3)}°`,
);

// Per-arc flip: try flipping each arc radius independently
const arcIdx = p3src.points
  .map((p, i) => ({ i, p }))
  .filter(({ p }) => p.radius != null && Number.isFinite(p.radius) && p.radius !== 0);
console.log("\n=== single-arc flips ===");
for (const { i, p } of arcIdx) {
  const one = {
    ...p3src,
    points: p3src.points.map((q, j) =>
      j === i ? { ...q, radius: -q.radius } : { ...q },
    ),
  };
  const s = summarize("PHD_P3", one);
  const t = s.m.poseAt(s.m.sMax);
  const n = nearestOnTrack(p1, t.x, t.y);
  const h = p1.poseAt(n.s);
  const st = s.m.poseAt(s.m.sMin);
  const ns = nearestOnTrack(p4a, st.x, st.y);
  const hst = p4a.poseAt(ns.s);
  console.log(
    `flip ${p.type}@${p.chainage.toFixed(2)} R=${p.radius}→${-p.radius}: maxR=${s.maxR.toFixed(3)} endSep=${n.dist.toFixed(3)} endDH=${headingDeltaDeg(t.heading, h.heading).toFixed(2)} startSep=${ns.dist.toFixed(3)} startDH=${headingDeltaDeg(st.heading, hst.heading).toFixed(2)}`,
  );
}

// Sheet center vs implied hand: for each PC with R, compare chord vs center
console.log("\n=== sheet center vs signed R (chord bisector sense) ===");
for (let i = 0; i < p3src.points.length - 1; i++) {
  const a = p3src.points[i];
  const b = p3src.points[i + 1];
  if (a.radius == null || !Number.isFinite(a.radius) || a.radius === 0) continue;
  if (a.circleCenterX == null || a.circleCenterY == null) {
    console.log(`${a.type}→${b.type}: R=${a.radius} (no sheet center)`);
    continue;
  }
  // local coords
  const ax = a.easting - origin.easting;
  const ay = a.northing - origin.northing;
  const bx = b.easting - origin.easting;
  const by = b.northing - origin.northing;
  const cx = a.circleCenterX - origin.easting;
  const cy = a.circleCenterY - origin.northing;
  const chordX = bx - ax;
  const chordY = by - ay;
  const midX = 0.5 * (ax + bx);
  const midY = 0.5 * (ay + by);
  const toC_x = cx - midX;
  const toC_y = cy - midY;
  // cross z of chord × (mid→center): >0 means center left of chord direction
  const cross = chordX * toC_y - chordY * toC_x;
  const sheetLeft = cross > 0;
  // convention in this codebase: +R = left turn (CCW)
  const signedLeft = a.radius > 0;
  console.log(
    `${a.type}@${a.chainage.toFixed(2)}→${b.type}: R=${a.radius} sheetCenter=${sheetLeft ? "LEFT" : "RIGHT"} signedR=${signedLeft ? "LEFT(+)" : "RIGHT(-)"} ${sheetLeft === signedLeft ? "MATCH" : "MISMATCH"} |C-mid|=${hypot(toC_x, toC_y).toFixed(3)} |R|=${Math.abs(a.radius)}`,
  );
}
