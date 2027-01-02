/**
 * Diagnose TMC_TT_XOVER_3 reconstruction weirdness after tip XY move.
 * Usage: npx tsx scripts/probe_xover3_weird.mjs
 */
import { readFileSync } from "node:fs";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { buildTrackNetwork, nearestOnTrack } from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const NAME = "TMC_TT_XOVER_3";
const { alignments } = prepareTmlAlignments(
  readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
);
const origin = {
  easting: alignments.find((a) => a.name === "TML_Down").points[0].easting,
  northing: alignments.find((a) => a.name === "TML_Down").points[0].northing,
};
const raw = alignments.find((a) => a.name === NAME);
const aln = buildAlignment(NAME, raw.points, 0.5, origin);

console.log("=== sheet points (after prepare) ===");
for (const p of raw.points) {
  console.log(
    `  ${p.type}@${p.chainage.toFixed(4)} N=${p.northing?.toFixed(4)} E=${p.easting?.toFixed(4)} R=${p.radius ?? ""} note=${p.note ?? ""}`,
  );
}

console.log("\n=== controls / elements / residuals ===");
for (const c of aln.controlLocal) {
  console.log(`  ctrl ${c.type}@${c.chainage.toFixed(3)} note=${c.note ?? ""}`);
}
for (const el of aln.elements) {
  const chord = hypot(
    aln.poseAt(el.s1).x - aln.poseAt(el.s0).x,
    aln.poseAt(el.s1).y - aln.poseAt(el.s0).y,
  );
  // Integrated end vs control
  const end = aln.poseAt(el.s1);
  const ctrl = aln.controlLocal.find((c) => Math.abs(c.chainage - el.s1) < 1e-3);
  const snapErr = ctrl ? hypot(end.x - ctrl.x, end.y - ctrl.y) : NaN;
  console.log(
    `  el ${el.label} s=${el.s0.toFixed(2)}..${el.s1.toFixed(2)} L=${el.length.toFixed(3)} R=${el.radius} poseChord=${chord.toFixed(3)} snapErr@s1=${snapErr.toFixed(3)}`,
  );
}
for (const r of aln.residuals) {
  console.log(`  residual ${r.type}@${r.chainage.toFixed(2)} err=${r.errorM.toFixed(3)}m`);
}

// Pairwise sheet chord vs Δch
console.log("\n=== consecutive control chords vs Δch ===");
for (let i = 0; i < aln.controlLocal.length - 1; i++) {
  const a = aln.controlLocal[i];
  const b = aln.controlLocal[i + 1];
  const chord = hypot(b.x - a.x, b.y - a.y);
  const dch = b.chainage - a.chainage;
  console.log(
    `  ${a.type}@${a.chainage.toFixed(2)}→${b.type}@${b.chainage.toFixed(2)} Δch=${dch.toFixed(3)} chord=${chord.toFixed(3)} ratio=${(chord / dch).toFixed(3)}`,
  );
}

// Where does integrated POB→PC land vs actual PC?
const pob = aln.controlLocal[0];
const pc = aln.controlLocal[1];
const mid = aln.poseAt((pob.chainage + pc.chainage) / 2);
const atPcChain = aln.poseAt(pc.chainage);
console.log("\n=== integrated vs control at PC ===");
console.log(`  control PC xy: (${pc.x.toFixed(3)}, ${pc.y.toFixed(3)})`);
console.log(`  poseAt(PC.ch): (${atPcChain.x.toFixed(3)}, ${atPcChain.y.toFixed(3)})`);
console.log(`  mid pose: (${mid.x.toFixed(3)}, ${mid.y.toFixed(3)})`);

const net = buildTrackNetwork(alignments, 2);
const via = net.tracks[NAME];
const tt2 = net.tracks.TMC_TT2;
const tt1 = net.tracks.TMC_TT1;
console.log("\n=== network tips ===");
console.log(`  live s=${via.sMin.toFixed(2)}..${via.sMax.toFixed(2)}`);
for (const which of ["start", "end"]) {
  const s = which === "start" ? via.sMin : via.sMax;
  const p = via.poseAt(s);
  for (const [nm, h] of [
    ["TT2", tt2],
    ["TT1", tt1],
  ]) {
    const n = nearestOnTrack(h, p.x, p.y);
    const dH =
      (Math.abs(((((p.heading - h.poseAt(n.s).heading + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI) *
        180) /
      Math.PI;
    console.log(
      `  ${which} vs ${nm}: @${n.s.toFixed(2)} sep=${n.dist.toFixed(3)} dH=${Math.min(dH, Math.abs(180 - dH)).toFixed(2)}°`,
    );
  }
}
for (const sw of net.switches.filter((s) => /xover_3/i.test(s.id))) {
  console.log(`  switch ${sw.id} ${sw.trackId}@${sw.chainage.toFixed(2)}:${sw.controlType}`);
}

// Compare to sister XOVER_4A (same PC→PT→POE pattern)
for (const sib of ["TMC_TT_XOVER_4A", "TMC_TT_XOVER_2"]) {
  const r = alignments.find((a) => a.name === sib);
  if (!r) continue;
  const a = buildAlignment(sib, r.points, 1, origin);
  console.log(`\n=== sibling ${sib} chords ===`);
  for (let i = 0; i < a.controlLocal.length - 1; i++) {
    const p0 = a.controlLocal[i];
    const p1 = a.controlLocal[i + 1];
    const chord = hypot(p1.x - p0.x, p1.y - p0.y);
    const dch = p1.chainage - p0.chainage;
    console.log(
      `  ${p0.type}@${p0.chainage.toFixed(2)}→${p1.type}@${p1.chainage.toFixed(2)} Δch=${dch.toFixed(2)} chord=${chord.toFixed(2)} ratio=${(chord / dch).toFixed(3)}`,
    );
  }
  console.log(
    "  residuals",
    a.residuals.map((x) => `${x.type}:${x.errorM.toFixed(3)}`).join(" | ") || "(none)",
  );
}
