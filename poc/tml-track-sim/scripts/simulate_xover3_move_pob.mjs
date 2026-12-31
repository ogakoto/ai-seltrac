/**
 * What if TMC_TT_XOVER_3 POB XY is moved to TMC_TT2 PC@92238.201?
 * Compare: (A) XY-only (B) XY + set POB chainage to seam (C) prior truncate.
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
const rawTt2 = alignments.find((a) => a.name === "TMC_TT2");
const tt2 = buildAlignment("TMC_TT2", rawTt2.points, 0.5, origin);
const tt1 = buildAlignment(
  "TMC_TT1",
  alignments.find((a) => a.name === "TMC_TT1").points,
  0.5,
  origin,
);

const pcSheet = rawTt2.points.find(
  (p) => p.type === "PC" && Math.abs(p.chainage - 92238.201) < 0.05,
);
const pcCtrl = tt2.controlLocal.find((c) => Math.abs(c.chainage - 92238.201) < 0.05);
console.log("TT2 PC sheet:", {
  ch: pcSheet?.chainage,
  N: pcSheet?.northing,
  E: pcSheet?.easting,
});

const x0 = buildAlignment("TMC_TT_XOVER_3", rawX.points, 0.5, origin);
const seam = nearestOnTrack(x0, pcCtrl.x, pcCtrl.y);

function absDh(a, b) {
  let d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  d = (Math.abs(d) * 180) / Math.PI;
  return Math.min(d, Math.abs(180 - d));
}

function report(label, aln) {
  const m = buildAlignment(label, aln.points, 0.5, origin);
  const maxR = Math.max(0, ...m.residuals.map((r) => r.dist || 0));
  const hot = m.residuals
    .filter((r) => r.dist > 0.05)
    .map((r) => `${r.type}@${r.chainage.toFixed(1)} ${r.dist.toFixed(3)}m`);
  const tip = m.poseAt(m.sMin);
  const end = m.poseAt(m.sMax);
  const n2 = nearestOnTrack(tt2, tip.x, tip.y);
  const n1 = nearestOnTrack(tt1, end.x, end.y);
  const hp2 = tt2.poseAt(n2.s);
  const hp1 = tt1.poseAt(n1.s);
  // chord POB→PC vs chainage
  const pob = m.controlLocal[0];
  const pc = m.controlLocal.find((c) => c.type === "PC");
  let chord = null;
  let dCh = null;
  if (pob && pc) {
    chord = hypot(pc.x - pob.x, pc.y - pob.y);
    dCh = Math.abs(pc.chainage - pob.chainage);
  }
  console.log(`\n=== ${label} ===`);
  console.log(
    `s=${m.sMin.toFixed(3)}..${m.sMax.toFixed(3)} len=${(m.sMax - m.sMin).toFixed(2)}`,
  );
  console.log(
    "ctrls:",
    m.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "),
  );
  console.log(
    `start→TT2: sep=${n2.dist.toFixed(4)} @${n2.s.toFixed(2)} dH=${absDh(tip.heading, hp2.heading).toFixed(3)}°`,
  );
  console.log(
    `end→TT1:   sep=${n1.dist.toFixed(4)} @${n1.s.toFixed(2)} dH=${absDh(end.heading, hp1.heading).toFixed(3)}°`,
  );
  if (chord != null) {
    console.log(
      `POB→PC chord=${chord.toFixed(3)} m  Δch=${dCh.toFixed(3)} m  ratio=${(chord / dCh).toFixed(4)}`,
    );
  }
  console.log(
    `max residual=${Number.isFinite(maxR) ? maxR.toFixed(4) : "n/a"}`,
    hot.length ? `| hot: ${hot.join("; ")}` : "",
  );
  return m;
}

// Baseline
report("BASELINE", rawX);

// A) XY only — keep POB chainage 0
const aOnly = {
  name: "TMC_TT_XOVER_3",
  points: rawX.points.map((p, i) =>
    i === 0
      ? {
          ...p,
          northing: pcSheet.northing,
          easting: pcSheet.easting,
        }
      : { ...p },
  ),
  sheetPoints: rawX.sheetPoints.map((p, i) =>
    i === 0
      ? {
          ...p,
          northing: pcSheet.northing,
          easting: pcSheet.easting,
        }
      : { ...p },
  ),
};
report("A_XY_ONLY (POB@0 → PC XY)", aOnly);

// B) XY + move POB chainage to seam (~43.89), keep later chainages
const bCh = {
  name: "TMC_TT_XOVER_3",
  points: rawX.points.map((p, i) =>
    i === 0
      ? {
          ...p,
          northing: pcSheet.northing,
          easting: pcSheet.easting,
          chainage: seam.s,
          rawChainage: seam.s,
        }
      : { ...p },
  ),
  sheetPoints: rawX.sheetPoints.map((p, i) =>
    i === 0
      ? {
          ...p,
          northing: pcSheet.northing,
          easting: pcSheet.easting,
          chainage: seam.s,
          rawChainage: seam.s,
        }
      : { ...p },
  ),
};
report("B_XY+CH (POB@seam ch + PC XY)", bCh);

// C) truncate (geometry trim) for comparison
const truncated = truncateAlignmentStart(x0, seam.s);
report("C_TRUNCATE_START", {
  name: "TMC_TT_XOVER_3",
  points: truncated.controlLocal.map((c) => {
    // rebuild crude points from controlLocal — better use original with filter
    const src = rawX.points.find(
      (p) => p.type === c.type && Math.abs(p.chainage - c.chainage) < 0.02,
    );
    if (src) return { ...src };
    // synthetic POB at trim
    return {
      type: c.type,
      chainage: c.chainage,
      northing: c.y + origin.northing,
      easting: c.x + origin.easting,
    };
  }),
  sheetPoints: [],
});

// Cleaner C: edit points — drop geometry before seam by replacing POB
const cPts = [
  {
    ...rawX.points[0],
    northing: pcSheet.northing,
    easting: pcSheet.easting,
    chainage: seam.s,
    rawChainage: seam.s,
  },
  ...rawX.points.filter((p) => p.chainage > seam.s + 0.01),
];
report("C2_REPLACE_POB_AT_SEAM", {
  name: "TMC_TT_XOVER_3",
  points: cPts,
  sheetPoints: cPts,
});

console.log("\n=== verdict ===");
console.log(
  "A XY-only: POB jumps to PC XY but chainage still 0 → POB→PC Δch=104m over ~60m chord → large residual / wrong arc.",
);
console.log(
  "B/C2 move POB to PC XY and set chainage≈seam (or drop stub): equivalent to trim; start tangent on TT2 PC; curve PC@104 kept.",
);
console.log(
  "Prefer truncate/replace-POB-at-seam over XY-only. Same outcome as prior trim proposal.",
);
