import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { nearestOnTrack } from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const text = readFileSync("C:/Users/Timo/OneDrive/test_alignment.csv", "utf8");
const alignments = parseAlignmentCsv(text);
const up = alignments.find((a) => a.name === "TML_Up");
const dn = alignments.find((a) => a.name === "TML_Down");
const origin = {
  easting: up.points.reduce((s, p) => s + p.easting, 0) / up.points.length,
  northing: up.points.reduce((s, p) => s + p.northing, 0) / up.points.length,
};

function dump(name, aln, lo, hi) {
  const m = buildAlignment(aln.name, aln.points, 2, origin);
  const bad = [...m.residuals].sort((a, b) => b.errorM - a.errorM).slice(0, 20);
  console.log(`\n=== Top residuals ${name} ===`);
  for (const r of bad) {
    console.log(
      `  ${r.errorM.toFixed(4)}m  ${r.type}  @${r.chainage.toFixed(3)}`,
    );
  }
  console.log(`\n=== Control points ${lo}..${hi} ===`);
  for (const p of aln.points) {
    if (p.chainage < lo || p.chainage > hi) continue;
    console.log(
      `  ${p.type.padEnd(4)} ch=${p.chainage.toFixed(3)} R=${p.radius ?? ""} Sp=${p.spiralLength ?? ""} ` +
        `N=${p.northing.toFixed(3)} E=${p.easting.toFixed(3)} ` +
        `cN=${p.circleNorthing ?? ""} cE=${p.circleEasting ?? ""}`,
    );
  }
  console.log(`\n=== Elements overlapping ${lo}..${hi} ===`);
  for (const e of m.elements) {
    if (e.s1 < lo || e.s0 > hi) continue;
    console.log(
      `  ${e.kind.padEnd(10)} ${e.s0.toFixed(2)}..${e.s1.toFixed(2)} ` +
        `L=${e.length.toFixed(2)} R=${e.radius}  ${e.label}`,
    );
  }
  // residual histogram
  const buckets = { lt1cm: 0, lt10cm: 0, lt1m: 0, lt10m: 0, ge10m: 0 };
  for (const r of m.residuals) {
    if (r.errorM < 0.01) buckets.lt1cm++;
    else if (r.errorM < 0.1) buckets.lt10cm++;
    else if (r.errorM < 1) buckets.lt1m++;
    else if (r.errorM < 10) buckets.lt10m++;
    else buckets.ge10m++;
  }
  console.log("residual buckets", buckets);
  return m;
}

const mu = dump("TML_Up", up, 86600, 87500);
const md = dump("TML_Down", dn, 86600, 87500);

console.log("\n=== Up/Down near-coincidence scan (step 1m, dist<0.5m) ===");
const hits = [];
for (let s = mu.sMin; s <= mu.sMax; s += 1) {
  const p = mu.poseAt(s);
  const near = nearestOnTrack(md, p.x, p.y);
  if (near.dist < 0.5) hits.push({ upS: s, dnS: near.s, d: near.dist });
}
// cluster
const clusters = [];
for (const h of hits) {
  const last = clusters[clusters.length - 1];
  if (!last || h.upS - last.upS1 > 20) {
    clusters.push({
      upS0: h.upS,
      upS1: h.upS,
      dnS0: h.dnS,
      dnS1: h.dnS,
      minD: h.d,
      n: 1,
    });
  } else {
    last.upS1 = h.upS;
    last.dnS1 = h.dnS;
    last.minD = Math.min(last.minD, h.d);
    last.n++;
  }
}
console.log(`hits=${hits.length} clusters=${clusters.length}`);
for (const c of clusters) {
  console.log(
    `  Up ${c.upS0.toFixed(0)}..${c.upS1.toFixed(0)} ↔ Down ${c.dnS0.toFixed(0)}..${c.dnS1.toFixed(0)} ` +
      `minD=${(c.minD * 1000).toFixed(1)}mm n=${c.n}`,
  );
}

// Check PT/PC radius-change splice continuity on Up
console.log("\n=== Consecutive type pairs with residual > 0.5m (Up) ===");
const muFull = buildAlignment(up.name, up.points, 5, origin);
const badPairs = muFull.residuals
  .filter((r) => r.errorM > 0.5)
  .sort((a, b) => b.errorM - a.errorM);
for (const r of badPairs.slice(0, 30)) {
  console.log(`  ${r.errorM.toFixed(3)}m  ${r.type} @${r.chainage.toFixed(2)}`);
}

// Join report summary
const j = JSON.parse(readFileSync("./scripts/tml_join_report.json", "utf8"));
const near = j.joins.filter((r) => r.distM <= 2);
const nearBad = near.filter((r) => r.flag !== "OK");
console.log(`\n=== Tips within 2m of main: ${near.length}, issues ${nearBad.length} ===`);
for (const r of nearBad.sort((a, b) => b.dHdeg - a.dHdeg || b.distM - a.distM)) {
  console.log(
    `  ${r.flag.padEnd(16)} ${r.via.padEnd(34)} ${r.tip} → ${r.main} ` +
      `@${r.mainS.toFixed(1)} d=${(r.distM * 1000).toFixed(1)}mm dH=${r.dHdeg.toFixed(2)}°`,
  );
}
const badRes = j.residuals
  .filter((r) => (r.maxResidual || 0) > 0.5)
  .sort((a, b) => b.maxResidual - a.maxResidual);
console.log(`\n=== Alignments maxResidual > 0.5m: ${badRes.length} ===`);
for (const r of badRes) {
  console.log(`  ${r.name.padEnd(40)} ${r.maxResidual.toFixed(4)}m`);
}
