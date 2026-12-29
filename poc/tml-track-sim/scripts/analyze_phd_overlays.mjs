/**
 * Find PHD/SPHD alignments that share substantial plan geometry in a
 * non-join way (likely old vs realigned overlays).
 *
 * Usage: npx tsx scripts/analyze_phd_overlays.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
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

const phd = alignments
  .filter((a) => /^(PHD_|SPHD_|XPHD)/i.test(a.name))
  .map((a) => buildAlignment(a.name, a.points, 2, origin));

console.log("# PHD/SPHD/XPHD tracks", phd.length);
for (const m of phd.sort((a, b) => a.name.localeCompare(b.name))) {
  const len = m.sMax - m.sMin;
  const ctrls = m.controlLocal.map((c) => c.type).join("-");
  console.log(
    `  ${m.name.padEnd(28)} len=${len.toFixed(1).padStart(8)}  s=${m.sMin.toFixed(1)}..${m.sMax.toFixed(1)}  ${ctrls}`,
  );
}

function headingDeltaDeg(a, b) {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (Math.abs(d) * 180) / Math.PI;
}

/**
 * Sample A along its length; measure how much lies on B (sep≤tol, optional dH).
 * Returns overlap length estimate + mean sep/dH on the overlapping samples.
 */
function overlapStats(a, b, step = 2, sepTol = 0.75, dhTol = 5) {
  let on = 0;
  let tot = 0;
  let sumSep = 0;
  let sumDh = 0;
  let firstS = null;
  let lastS = null;
  const runs = [];
  let run = null;

  for (let s = a.sMin; s <= a.sMax + 1e-9; s += step) {
    const ss = Math.min(s, a.sMax);
    tot++;
    const p = a.poseAt(ss);
    const n = nearestOnTrack(b, p.x, p.y);
    const hp = b.poseAt(n.s);
    const dH = headingDeltaDeg(p.heading, hp.heading);
    // also accept anti-parallel (opposite sense) as overlay
    const dHpar = Math.min(dH, Math.abs(180 - dH));
    const hit = n.dist <= sepTol && dHpar <= dhTol;
    if (hit) {
      on++;
      sumSep += n.dist;
      sumDh += dHpar;
      if (firstS == null) firstS = ss;
      lastS = ss;
      if (!run) run = { s0: ss, s1: ss };
      else run.s1 = ss;
    } else if (run) {
      runs.push(run);
      run = null;
    }
  }
  if (run) runs.push(run);

  const lenA = a.sMax - a.sMin;
  const overlapLen = on * step;
  // merge tip-only: ignore if only near tips (<15m total or <8% of shorter)
  return {
    a: a.name,
    b: b.name,
    lenA,
    lenB: b.sMax - b.sMin,
    overlapLen: Math.min(overlapLen, lenA),
    fracA: lenA > 0 ? overlapLen / lenA : 0,
    fracB: b.sMax > b.sMin ? overlapLen / (b.sMax - b.sMin) : 0,
    meanSep: on ? sumSep / on : null,
    meanDh: on ? sumDh / on : null,
    span: firstS != null ? [firstS, lastS] : null,
    runs: runs.map((r) => ({
      s0: r.s0,
      s1: r.s1,
      len: r.s1 - r.s0,
    })),
    longestRun: runs.reduce((m, r) => Math.max(m, r.s1 - r.s0), 0),
  };
}

const pairs = [];
for (let i = 0; i < phd.length; i++) {
  for (let j = i + 1; j < phd.length; j++) {
    const st = overlapStats(phd[i], phd[j]);
    // significant body overlap
    if (st.longestRun < 25 && st.overlapLen < 40) continue;
    if (st.fracA < 0.15 && st.fracB < 0.15 && st.overlapLen < 80) continue;
    pairs.push(st);
  }
}

pairs.sort((a, b) => b.overlapLen - a.overlapLen);

console.log("\n# significant plan-overlap pairs (sep≤0.75m, dH≤5° or anti-parallel)");
console.log(
  "a\tb\tovl_m\tfracA\tfracB\tmeanSep\tmeanDh\tlongestRun\tspanA",
);
for (const p of pairs) {
  console.log(
    [
      p.a,
      p.b,
      p.overlapLen.toFixed(0),
      (100 * p.fracA).toFixed(0) + "%",
      (100 * p.fracB).toFixed(0) + "%",
      p.meanSep.toFixed(3),
      p.meanDh.toFixed(2),
      p.longestRun.toFixed(0),
      p.span ? `${p.span[0].toFixed(0)}..${p.span[1].toFixed(0)}` : "-",
    ].join("\t"),
  );
}

// Classify: SPHD vs PHD name twins, nearly-coincident full body, tip-join only
function family(name) {
  // strip SPHD_/PHD_/XPHD prefixes and normalize
  return name
    .replace(/^SPHD_/i, "")
    .replace(/^PHD_/i, "")
    .replace(/^XPHD/i, "XPHD")
    .replace(/-/g, "_")
    .toUpperCase();
}

console.log("\n# name-twin candidates (PHD_* ↔ SPHD_*)");
const byFam = new Map();
for (const m of phd) {
  const f = family(m.name);
  if (!byFam.has(f)) byFam.set(f, []);
  byFam.get(f).push(m.name);
}
for (const [f, names] of [...byFam.entries()].sort()) {
  if (names.length < 2) continue;
  console.log(`  ${f}: ${names.join(", ")}`);
}

// For each twin pair, print overlap
console.log("\n# twin overlap detail");
const twinRows = [];
for (const [f, names] of byFam) {
  if (names.length < 2) continue;
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const a = phd.find((m) => m.name === names[i]);
      const b = phd.find((m) => m.name === names[j]);
      const st = overlapStats(a, b, 1, 1.0, 8);
      twinRows.push(st);
      console.log(
        `  ${a.name} ↔ ${b.name}: ovl=${st.overlapLen.toFixed(0)}m (${(100 * st.fracA).toFixed(0)}% of A, ${(100 * st.fracB).toFixed(0)}% of B) meanSep=${st.meanSep?.toFixed(3)} meanDh=${st.meanDh?.toFixed(2)} longest=${st.longestRun.toFixed(0)}`,
      );
    }
  }
}

// High-frac overlays that aren't tip stubs between connected roads:
// fracA>50% or fracB>50% with longestRun>50 → likely obsolete duplicate
console.log("\n# LIKELY nonsensical overlays (body coincidence ≥50% of shorter, run≥40m)");
const suspects = [];
for (const p of pairs) {
  const shorter = Math.min(p.lenA, p.lenB);
  const fracShort = p.overlapLen / shorter;
  if (fracShort < 0.5 || p.longestRun < 40) continue;
  suspects.push({ ...p, fracShort });
  console.log(
    `  ${p.a} ↔ ${p.b}: ${(100 * fracShort).toFixed(0)}% of shorter (${shorter.toFixed(0)}m), ovl≈${p.overlapLen.toFixed(0)}m, sep≈${p.meanSep.toFixed(3)}m dH≈${p.meanDh.toFixed(1)}°`,
  );
}

mkdirSync(new URL("../.local", import.meta.url), { recursive: true });
writeFileSync(
  new URL("../.local/phd_overlays.json", import.meta.url),
  JSON.stringify({ pairs, twinRows, suspects }, null, 2),
);
console.log("\nwrote .local/phd_overlays.json");
