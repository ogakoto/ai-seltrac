/**
 * Probe one VA issue cluster by sheet chainage / continuous window.
 * Usage: npx tsx scripts/probe_va_issue.mjs TML_Down 102031.791
 *    or: npx tsx scripts/probe_va_issue.mjs TML_Down --cont 102030
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseVerticalAlignmentCsv } from "../src/data/parseVerticalAlignmentCsv.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const name = args[0] ?? "TML_Down";
let rawTarget = null;
let contTarget = null;
for (let i = 1; i < args.length; i++) {
  if (args[i] === "--cont") contTarget = Number(args[++i]);
  else rawTarget = Number(args[i]);
}

const va = parseVerticalAlignmentCsv(
  readFileSync(join(root, "src/data/tml_vertical_alignment.csv"), "utf8"),
);
const aln = va.find((a) => a.name === name);
if (!aln) {
  console.error("alignment not found", name);
  process.exit(1);
}

function near(p, raw, cont) {
  if (raw != null && p.rawChainage != null && Math.abs(p.rawChainage - raw) < 0.05) {
    return true;
  }
  if (cont != null && Math.abs(p.chainage - cont) < 0.5) return true;
  return false;
}

let anchor = aln.points.find(
  (p) =>
    (p.type === "PVC" || p.type === "PVI") && near(p, rawTarget, contTarget),
);
if (!anchor) {
  anchor = aln.points.find((p) => near(p, rawTarget, contTarget));
}
if (!anchor) {
  console.error("no point near", { rawTarget, contTarget });
  process.exit(1);
}

const idx = aln.points.indexOf(anchor);
// find enclosing PVC
let pvcIdx = idx;
while (pvcIdx > 0 && aln.points[pvcIdx].type !== "PVC") pvcIdx--;
if (aln.points[pvcIdx].type !== "PVC") {
  // orphan / odd — just dump neighbors
  pvcIdx = Math.max(0, idx - 2);
}

const lo = aln.points[pvcIdx].chainage - 150;
const hi = aln.points[pvcIdx].chainage + 200;
console.log(`# ${name} window cont ${lo.toFixed(1)} … ${hi.toFixed(1)}`);
console.log(
  "type | prefix | chainage | original | cont | elev | grade% | R | K",
);
for (const p of aln.sheetPoints) {
  if (p.chainage < lo || p.chainage > hi) continue;
  console.log(
    [
      p.type,
      p.chainagePrefix ?? "",
      p.rawChainage != null ? p.rawChainage.toFixed(3) : "",
      p.originalChainage != null ? p.originalChainage.toFixed(3) : "—",
      p.chainage.toFixed(3),
      p.elevation != null ? p.elevation.toFixed(4) : "",
      p.gradePercent != null ? String(p.gradePercent) : "",
      p.radius != null ? String(p.radius) : "",
      p.kValue ?? p.calculatedKValue ?? "",
    ].join(" | "),
  );
}

const pvc = aln.points[pvcIdx];
const pvi = aln.points[pvcIdx + 1];
const pvt = aln.points[pvcIdx + 2];
if (pvc?.type === "PVC" && pvi?.type === "PVI" && pvt?.type === "PVT") {
  const g1 = pvc.gradePercent;
  const g2 = pvt.gradePercent;
  const L = pvt.chainage - pvc.chainage;
  const L1 = pvi.chainage - pvc.chainage;
  const L2 = pvt.chainage - pvi.chainage;
  console.log("\n## Curve check");
  console.log({
    PVC: sheetRef(pvc),
    PVI: sheetRef(pvi),
    PVT: sheetRef(pvt),
    g1,
    g2,
    L: round(L),
    L1: round(L1),
    L2: round(L2),
    A: g1 != null && g2 != null ? round(Math.abs(g2 - g1)) : null,
    R: pvi.radius,
    LfromR:
      pvi.radius != null && g1 != null && g2 != null
        ? round((Math.abs(pvi.radius) * Math.abs(g2 - g1)) / 100)
        : null,
  });
  if (g1 != null && g2 != null) {
    const m1 = g1 / 100;
    const m2 = g2 / 100;
    const denom = m1 - m2;
    let sIx;
    let zIx;
    if (Math.abs(denom) < 1e-15) {
      sIx = 0.5 * (pvc.chainage + pvt.chainage);
      zIx = pvc.elevation + m1 * (sIx - pvc.chainage);
    } else {
      sIx =
        (pvt.elevation -
          pvc.elevation -
          m2 * pvt.chainage +
          m1 * pvc.chainage) /
        denom;
      zIx = pvc.elevation + m1 * (sIx - pvc.chainage);
    }
    const zPvtPred = pvc.elevation + ((g1 + g2) / 200) * L;
    const gBack = ((pvi.elevation - pvc.elevation) / L1) * 100;
    const gAhead = ((pvt.elevation - pvi.elevation) / L2) * 100;
    console.log("tangentIntersection", {
      cont: round(sIx),
      elev: round(zIx, 4),
      dS_vs_PVI: round(pvi.chainage - sIx),
      dZ_vs_PVI: round(pvi.elevation - zIx, 4),
    });
    console.log("parabolaPVT", {
      predicted: round(zPvtPred, 4),
      sheet: pvt.elevation,
      dZ: round(zPvtPred - pvt.elevation, 4),
    });
    console.log("elevImpliedGrades", {
      back_PVC_to_PVI: round(gBack, 4),
      sheet_PVC: g1,
      ahead_PVI_to_PVT: round(gAhead, 4),
      sheet_PVT: g2,
    });
    console.log(
      "\nHypothesis: if sheet grades are wrong but elevs/PVI OK, use elev-implied grades;",
    );
    console.log(
      "if PVI chainage/elev wrong, recompute PVI from sheet g1/g2 + PVC/PVT elevs.",
    );
  }
}

function sheetRef(p) {
  return {
    type: p.type,
    prefix: p.chainagePrefix ?? "",
    chainage: p.rawChainage,
    original: p.originalChainage ?? null,
    elev: p.elevation,
    grade: p.gradePercent ?? null,
    R: p.radius ?? null,
  };
}

function round(n, d = 3) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}
