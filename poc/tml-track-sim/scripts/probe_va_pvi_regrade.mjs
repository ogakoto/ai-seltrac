/**
 * Recalc mid-grade between two PVIs; rebuild PVC/PVT with sheet R unchanged.
 * Usage:
 *   npx tsx scripts/probe_va_pvi_regrade.mjs
 *   npx tsx scripts/probe_va_pvi_regrade.mjs TML_Down 137798.1345 137939.2756
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseVerticalAlignmentCsv } from "../src/data/parseVerticalAlignmentCsv.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const name = process.argv[2] ?? "TML_Up";
const chA = Number(process.argv[3] ?? 137798.189);
const chB = Number(process.argv[4] ?? 137939.3857);

const aln = parseVerticalAlignmentCsv(
  readFileSync(join(root, "src/data/tml_vertical_alignment.csv"), "utf8"),
).find((a) => a.name === name);
if (!aln) throw new Error(`alignment ${name} not found`);

const pviA = aln.points.find(
  (p) => p.type === "PVI" && Math.abs((p.rawChainage ?? 0) - chA) < 0.05,
);
const pviB = aln.points.find(
  (p) => p.type === "PVI" && Math.abs((p.rawChainage ?? 0) - chB) < 0.05,
);
if (!pviA || !pviB) throw new Error("PVI A/B not found");

// sheet neighbors for inbound/outbound grades
const iA = aln.points.indexOf(pviA);
const iB = aln.points.indexOf(pviB);
const pvcA = aln.points[iA - 1];
const pvtA = aln.points[iA + 1];
const pvcB = aln.points[iB - 1];
const pvtB = aln.points[iB + 1];
console.log(`# ${name} PVI–PVI regrade`);

const sA = pviA.rawChainage;
const zA = pviA.elevation;
const sB = pviB.rawChainage;
const zB = pviB.elevation;
const gMid = ((zB - zA) / (sB - sA)) * 100;

// inbound to A: level 0 from sheet PVC grade; outbound from B: sheet PVT grade
const gIn = pvcA.gradePercent ?? 0;
const gOut = pvtB.gradePercent;

const RA = Math.abs(pviA.radius);
const RB = Math.abs(pviB.radius);

const A1 = Math.abs(gMid - gIn);
const A2 = Math.abs(gOut - gMid);
const L1 = (RA * A1) / 100;
const L2 = (RB * A2) / 100;

// Symmetric limbs about PVI (equal PVC–PVI / PVI–PVT)
const pvcA_s = sA - L1 / 2;
const pvtA_s = sA + L1 / 2;
const pvcB_s = sB - L2 / 2;
const pvtB_s = sB + L2 / 2;

// Elev on tangents
const pvcA_z = zA - (gIn / 100) * (sA - pvcA_s); // = zA when gIn=0
const pvtA_z = zA + (gMid / 100) * (pvtA_s - sA);
const pvcB_z = zB - (gMid / 100) * (sB - pvcB_s);
const pvtB_z = zB + (gOut / 100) * (pvtB_s - sB);

function row(label, sheet, neu) {
  console.log(label);
  console.log(
    "  sheet ",
    fmt(sheet),
  );
  console.log(
    "  new   ",
    fmt(neu),
  );
  console.log(
    "  delta ",
    {
      ch: round((neu.ch ?? 0) - (sheet.ch ?? 0)),
      z: round((neu.z ?? 0) - (sheet.z ?? 0), 4),
      g: neu.g != null && sheet.g != null ? round(neu.g - sheet.g, 4) : null,
      R: neu.R ?? sheet.R,
    },
  );
}

function fmt(o) {
  return {
    ch: o.ch != null ? round(o.ch) : null,
    z: o.z != null ? round(o.z, 4) : null,
    g: o.g != null ? round(o.g, 4) : null,
    R: o.R ?? null,
  };
}

function round(n, d = 3) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

console.log("## PVI–PVI mid grade (as-built level at A kept)");
console.log({
  PVI_A: { ch: sA, z: zA, R: pviA.radius },
  PVI_B: { ch: sB, z: zB, R: pviB.radius },
  ds: round(sB - sA),
  dz: round(zB - zA, 4),
  gMid_pct: round(gMid, 4),
  gIn,
  gOut,
  A1: round(A1, 4),
  A2: round(A2, 4),
  L1: round(L1, 3),
  L2: round(L2, 3),
  gap_PVT_A_to_PVC_B: round(pvcB_s - pvtA_s, 3),
});

console.log("\n## Rebuilt points (R unchanged, symmetric L about each PVI)");
row(
  "PVC @ curve A",
  { ch: pvcA.rawChainage, z: pvcA.elevation, g: pvcA.gradePercent, R: null },
  { ch: pvcA_s, z: pvcA_z, g: gIn, R: null },
);
row(
  "PVI A (fixed)",
  { ch: sA, z: zA, g: null, R: pviA.radius },
  { ch: sA, z: zA, g: null, R: pviA.radius },
);
row(
  "PVT @ curve A",
  { ch: pvtA.rawChainage, z: pvtA.elevation, g: pvtA.gradePercent, R: null },
  { ch: pvtA_s, z: pvtA_z, g: gMid, R: null },
);
row(
  "PVC @ curve B",
  { ch: pvcB.rawChainage, z: pvcB.elevation, g: pvcB.gradePercent, R: null },
  { ch: pvcB_s, z: pvcB_z, g: gMid, R: null },
);
row(
  "PVI B (fixed)",
  { ch: sB, z: zB, g: null, R: pviB.radius },
  { ch: sB, z: zB, g: null, R: pviB.radius },
);
row(
  "PVT @ curve B",
  { ch: pvtB.rawChainage, z: pvtB.elevation, g: pvtB.gradePercent, R: null },
  { ch: pvtB_s, z: pvtB_z, g: gOut, R: null },
);

// Check tangent continuity on mid grade between PVT_A and PVC_B
const gCheck = ((pvcB_z - pvtA_z) / (pvcB_s - pvtA_s)) * 100;
console.log("\n## Mid-tangent check PVT_A → PVC_B");
console.log({
  g_expected: round(gMid, 4),
  g_from_new_elevs: round(gCheck, 4),
  ok: Math.abs(gCheck - gMid) < 1e-6,
});
