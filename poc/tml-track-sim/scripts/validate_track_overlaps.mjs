/**
 * Scan prepared TML package for body plan-overlaps that are not tip stubs.
 * Usage: npx tsx scripts/validate_track_overlaps.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { nearestOnTrack } from "../src/network/trackNetwork.ts";

const MAIN = new Set(["TML_Up", "TML_Down"]);
const SEP_TOL = 0.75;
const DH_TOL = 5;
const STEP = 2;
/** Ignore tip-only / short runs shorter than this (m). */
const MIN_RUN = 40;
/** Flag if overlap covers this fraction of the shorter track. */
const FRAC_SHORT = 0.35;

const { alignments } = prepareTmlAlignments(
  readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
);
const origin = {
  easting: alignments.find((a) => a.name === "TML_Down").points[0].easting,
  northing: alignments.find((a) => a.name === "TML_Down").points[0].northing,
};

const models = alignments
  .filter((a) => !MAIN.has(a.name))
  .map((a) => buildAlignment(a.name, a.points, 2, origin))
  .sort((a, b) => a.name.localeCompare(b.name));

console.log("# non-main tracks scanned", models.length);

function absDhDeg(a, b) {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  const deg = (Math.abs(d) * 180) / Math.PI;
  return Math.min(deg, Math.abs(180 - deg));
}

function overlapStats(a, b) {
  let on = 0;
  let sumSep = 0;
  let sumDh = 0;
  let first = null;
  let last = null;
  let run = null;
  const runs = [];
  for (let s = a.sMin; s <= a.sMax + 1e-9; s += STEP) {
    const ss = Math.min(s, a.sMax);
    const p = a.poseAt(ss);
    const n = nearestOnTrack(b, p.x, p.y);
    const hp = b.poseAt(n.s);
    const dH = absDhDeg(p.heading, hp.heading);
    const hit = n.dist <= SEP_TOL && dH <= DH_TOL;
    if (hit) {
      on++;
      sumSep += n.dist;
      sumDh += dH;
      if (first == null) first = ss;
      last = ss;
      if (!run) run = { s0: ss, s1: ss };
      else run.s1 = ss;
    } else if (run) {
      runs.push(run);
      run = null;
    }
  }
  if (run) runs.push(run);
  const lenA = a.sMax - a.sMin;
  const lenB = b.sMax - b.sMin;
  const overlapLen = Math.min(on * STEP, lenA);
  const longestRun = runs.reduce((m, r) => Math.max(m, r.s1 - r.s0), 0);
  return {
    a: a.name,
    b: b.name,
    lenA,
    lenB,
    overlapLen,
    fracA: lenA > 0 ? overlapLen / lenA : 0,
    fracB: lenB > 0 ? overlapLen / lenB : 0,
    fracShort: Math.min(lenA, lenB) > 0 ? overlapLen / Math.min(lenA, lenB) : 0,
    meanSep: on ? sumSep / on : null,
    meanDh: on ? sumDh / on : null,
    longestRun,
    span: first != null ? [first, last] : null,
    runs: runs.map((r) => ({ s0: r.s0, s1: r.s1, len: r.s1 - r.s0 })),
  };
}

/** Tip-stub like: overlap only near either tip of A or B. */
function looksLikeTipStub(st) {
  if (!st.span || st.longestRun < MIN_RUN) return true;
  const [s0, s1] = st.span;
  const nearAStart = s1 <= st.lenA * 0.15 + (st.a.startsWith ? 0 : 0);
  // use model extents via naming — recompute tip proximity from runs
  const tipPad = 30;
  // If every run is within tipPad of A's ends OR coverage is tiny vs both, tip-like
  // We don't have sMin here; span is in absolute chainage. Approximate:
  // tip stub if longest run < 80 AND fracShort < 0.25
  if (st.longestRun < 80 && st.fracShort < 0.25) return true;
  if (st.overlapLen < MIN_RUN) return true;
  return false;
}

const pairs = [];
for (let i = 0; i < models.length; i++) {
  for (let j = i + 1; j < models.length; j++) {
    const st = overlapStats(models[i], models[j]);
    if (st.longestRun < MIN_RUN && st.overlapLen < MIN_RUN) continue;
    pairs.push(st);
  }
}
pairs.sort((a, b) => b.overlapLen - a.overlapLen);

const suspects = pairs.filter(
  (p) =>
    p.longestRun >= MIN_RUN &&
    (p.fracShort >= FRAC_SHORT || p.overlapLen >= 100) &&
    !looksLikeTipStub(p),
);

// Also list realign-style: mid offset ~4-12m over long run (not coincident)
function realignMid(a, b, step = 10) {
  let midOn = 0;
  let midOff = 0;
  let maxSep = 0;
  let sumOff = 0;
  for (let s = a.sMin; s <= a.sMax; s += step) {
    const p = a.poseAt(s);
    const n = nearestOnTrack(b, p.x, p.y);
    const hp = b.poseAt(n.s);
    const dH = absDhDeg(p.heading, hp.heading);
    if (dH > 15) continue;
    if (n.dist <= SEP_TOL) midOn++;
    else if (n.dist <= 12) {
      midOff++;
      maxSep = Math.max(maxSep, n.dist);
      sumOff += n.dist;
    }
  }
  return {
    onM: midOn * step,
    offM: midOff * step,
    meanOff: midOff ? sumOff / midOff : null,
    maxSep,
  };
}

console.log(
  `\n# body coincident suspects (sep≤${SEP_TOL}m, run≥${MIN_RUN}m, ≥${(100 * FRAC_SHORT).toFixed(0)}% of shorter or ovl≥100m)`,
);
if (!suspects.length) console.log("  (none)");
for (const p of suspects) {
  console.log(
    `  ${p.a} ↔ ${p.b}: ovl≈${p.overlapLen.toFixed(0)}m (${(100 * p.fracShort).toFixed(0)}% shorter) longest=${p.longestRun.toFixed(0)} meanSep=${p.meanSep.toFixed(3)} dH=${p.meanDh.toFixed(2)}° span ${p.span[0].toFixed(0)}..${p.span[1].toFixed(0)}`,
  );
}

// Focused PHD/COMB/SPHD family
const phdNames = new Set(
  models
    .filter((m) => /^(PHD_|SPHD_|COMB_PHD_|XPHD)/i.test(m.name))
    .map((m) => m.name),
);
const phdSuspects = suspects.filter((p) => phdNames.has(p.a) && phdNames.has(p.b));
console.log(`\n# of which PHD/COMB/SPHD family: ${phdSuspects.length}`);

// Known E realign pair still present?
const e1 = models.find((m) => m.name === "PHD_E1_E3");
const e05 = models.find((m) => m.name === "SPHD_E05");
const e03 = models.find((m) => m.name === "SPHD_E03");
console.log("\n# known E-corridor status");
if (e1 && e05) {
  const st = overlapStats(e1, e05);
  const mid = realignMid(e1, e05);
  console.log(
    `  PHD_E1_E3 ↔ SPHD_E05: coincident ovl≈${st.overlapLen.toFixed(0)}m longest=${st.longestRun.toFixed(0)}; mid-near(≤12m)≈${mid.offM}m meanOff=${mid.meanOff?.toFixed(2)} max=${mid.maxSep.toFixed(2)}`,
  );
}
if (e1 && e03) {
  const st = overlapStats(e1, e03);
  console.log(
    `  PHD_E1_E3 ↔ SPHD_E03: coincident ovl≈${st.overlapLen.toFixed(0)}m (${(100 * st.fracShort).toFixed(0)}% shorter) longest=${st.longestRun.toFixed(0)}`,
  );
}
if (e05 && e03) {
  const st = overlapStats(e05, e03);
  console.log(
    `  SPHD_E05 ↔ SPHD_E03: coincident ovl≈${st.overlapLen.toFixed(0)}m longest=${st.longestRun.toFixed(0)}`,
  );
}

// Combined vs remaining SPHD/PHD remnants
console.log("\n# COMB_* vs any remaining source-like overlay");
for (const comb of models.filter((m) => m.name.startsWith("COMB_"))) {
  for (const other of models) {
    if (other.name === comb.name) continue;
    if (!/^(PHD_|SPHD_|COMB_|XPHD)/i.test(other.name)) continue;
    const st = overlapStats(comb, other);
    if (st.longestRun < MIN_RUN) continue;
    if (st.fracShort < 0.25 && st.overlapLen < 80) continue;
    console.log(
      `  ${comb.name} ↔ ${other.name}: ovl≈${st.overlapLen.toFixed(0)}m (${(100 * st.fracShort).toFixed(0)}% shorter) longest=${st.longestRun.toFixed(0)} meanSep=${st.meanSep.toFixed(3)}`,
    );
  }
}

// Top 25 raw overlaps for inspection (including tip-like)
console.log("\n# top 25 overlaps by length (any)");
for (const p of pairs.slice(0, 25)) {
  const tip = looksLikeTipStub(p) ? " tip?" : "";
  console.log(
    `  ${p.a} ↔ ${p.b}: ${p.overlapLen.toFixed(0)}m (${(100 * p.fracA).toFixed(0)}%/${(100 * p.fracB).toFixed(0)}%)${tip}`,
  );
}

mkdirSync(new URL("../.local", import.meta.url), { recursive: true });
writeFileSync(
  new URL("../.local/track_overlaps.json", import.meta.url),
  JSON.stringify({ suspects, phdSuspects, pairs: pairs.slice(0, 80) }, null, 2),
);
console.log("\nwrote .local/track_overlaps.json");
console.log(
  `\n# summary: suspects=${suspects.length} phdFamily=${phdSuspects.length} pairs_ge40m=${pairs.length}`,
);
