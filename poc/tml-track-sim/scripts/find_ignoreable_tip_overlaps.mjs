/**
 * List non-mainline tip control segments that lie FULLY on a main
 * (virtual-tangent stubs for curve/spiral construction). Ignore these
 * when placing the switch — put it at the diverge / end of the stub.
 *
 * Usage: npx tsx scripts/find_ignoreable_tip_overlaps.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { nearestOnTrack } from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const MAIN = new Set(["TML_Up", "TML_Down"]);
const MAX_SEP_M = 0.5;
const TOL_H_IN = 1.0;
const MIN_OVERLAP_M = 3;
const SAMPLE_STEP = 0.5;

const text = readFileSync(
  new URL("../src/data/tml_alignment.csv", import.meta.url),
  "utf8",
);
const { alignments } = normalizeNonMainlineToMainSense(parseAlignmentCsv(text));

const origin = {
  easting: alignments.find((a) => a.name === "TML_Down").points[0].easting,
  northing: alignments.find((a) => a.name === "TML_Down").points[0].northing,
};

const models = {};
for (const a of alignments) {
  models[a.name] = buildAlignment(a.name, a.points, 2, origin);
}

function headingDeltaDeg(a, b) {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (Math.abs(d) * 180) / Math.PI;
}

function nearestOnHostLocal(host, x, y, hintS, pad = 100) {
  const lo = Math.max(host.sMin, hintS - pad);
  const hi = Math.min(host.sMax, hintS + pad);
  let best = { s: hintS, dist: Infinity };
  for (let s = lo; s <= hi; s += 1) {
    const p = host.poseAt(s);
    const d = hypot(p.x - x, p.y - y);
    if (d < best.dist) best = { s, dist: d };
  }
  for (let s = best.s - 1; s <= best.s + 1; s += 0.1) {
    if (s < host.sMin || s > host.sMax) continue;
    const p = host.poseAt(s);
    const d = hypot(p.x - x, p.y - y);
    if (d < best.dist) best = { s, dist: d };
  }
  return best;
}

function onHost(branchPose, host, hintS) {
  let n = nearestOnHostLocal(host, branchPose.x, branchPose.y, hintS);
  if (n.dist > MAX_SEP_M * 5) {
    n = nearestOnTrack(host, branchPose.x, branchPose.y);
  }
  const hp = host.poseAt(n.s);
  const dH = Math.min(
    headingDeltaDeg(branchPose.heading, hp.heading),
    headingDeltaDeg(branchPose.heading, hp.heading + Math.PI),
  );
  return { n, dH, on: n.dist <= MAX_SEP_M && dH <= TOL_H_IN };
}

function tipOverlapRun(branch, host, fromStart) {
  const tipS = fromStart ? branch.sMin : branch.sMax;
  const tipPose = branch.poseAt(tipS);
  let hintS = tipS;
  if (hintS < host.sMin - 50 || hintS > host.sMax + 50) {
    const g = nearestOnTrack(host, tipPose.x, tipPose.y);
    if (g.dist > MAX_SEP_M * 5) return null;
    hintS = g.s;
  }
  const tipHit = onHost(tipPose, host, hintS);
  if (!tipHit.on) return null;

  let last = {
    branchS: tipS,
    hostS: tipHit.n.s,
    sep: tipHit.n.dist,
    dH: tipHit.dH,
  };
  hintS = tipHit.n.s;

  const dir = fromStart ? 1 : -1;
  const endS = fromStart ? branch.sMax : branch.sMin;
  for (
    let s = tipS + dir * SAMPLE_STEP;
    fromStart ? s <= endS : s >= endS;
    s += dir * SAMPLE_STEP
  ) {
    const hit = onHost(branch.poseAt(s), host, hintS);
    if (hit.on) {
      last = { branchS: s, hostS: hit.n.s, sep: hit.n.dist, dH: hit.dH };
      hintS = hit.n.s;
      continue;
    }
    break;
  }

  const overlapLen = Math.abs(last.branchS - tipS);
  if (overlapLen < MIN_OVERLAP_M) return null;
  return { tipS, divergeS: last.branchS, overlapLen, ...last };
}

/** Only segments whose both endpoints lie inside the tip-overlap run. */
function fullSegmentsInRange(aln, s0, s1) {
  const lo = Math.min(s0, s1);
  const hi = Math.max(s0, s1);
  const segs = [];
  for (let i = 0; i < aln.points.length - 1; i++) {
    const a = aln.points[i];
    const b = aln.points[i + 1];
    if (a.easting == null || b.easting == null) continue;
    const len = Math.abs(b.chainage - a.chainage);
    if (len < 0.2) continue;
    if (a.chainage < lo - 0.05 || b.chainage > hi + 0.05) continue;
    const chord = hypot(b.easting - a.easting, b.northing - a.northing);
    segs.push({
      index: i,
      pair: `${a.type}→${b.type}`,
      ch0: a.chainage,
      ch1: b.chainage,
      len,
      chord,
    });
  }
  return segs;
}

const vias = alignments.filter((a) => !MAIN.has(a.name));
const rows = [];

for (const via of vias) {
  const branch = models[via.name];
  for (const fromStart of [true, false]) {
    let best = null;
    for (const hostName of ["TML_Up", "TML_Down"]) {
      const run = tipOverlapRun(branch, models[hostName], fromStart);
      if (!run) continue;
      const segs = fullSegmentsInRange(via, run.tipS, run.divergeS);
      if (!segs.length) continue; // soft tip contact only — tip IS the switch
      if (!best || run.overlapLen > best.overlapLen) {
        best = {
          via: via.name,
          tip: fromStart ? "start" : "end",
          host: hostName,
          tipS: run.tipS,
          divergeS: run.divergeS,
          overlapLen: run.overlapLen,
          hostS: run.hostS,
          segs,
        };
      }
    }
    if (best) rows.push(best);
  }
}

rows.sort(
  (a, b) => a.via.localeCompare(b.via) || a.tip.localeCompare(b.tip),
);

console.log(
  [
    "via",
    "tip",
    "host",
    "overlap_m",
    "ignore_segments",
    "switch_via_ch",
    "host_ch",
  ].join("\t"),
);

for (const r of rows) {
  const segStr = r.segs
    .map((s) => `[${s.index}] ${s.pair} (${s.len.toFixed(1)}m)`)
    .join("; ");
  console.log(
    [
      r.via,
      r.tip,
      r.host,
      r.overlapLen.toFixed(1),
      segStr,
      r.divergeS.toFixed(2),
      r.hostS.toFixed(1),
    ].join("\t"),
  );
}

console.log(`\n# ${rows.length} tip stubs with FULL ignoreable control segments`);
console.log(`# on ${new Set(rows.map((r) => r.via)).size} vias`);

const outPath = new URL("../.local/ignoreable_tip_overlaps.json", import.meta.url);
try {
  writeFileSync(outPath, JSON.stringify(rows, null, 2));
  console.log(`# wrote ${outPath.pathname}`);
} catch {
  // .local may be absent — stdout is enough
}
