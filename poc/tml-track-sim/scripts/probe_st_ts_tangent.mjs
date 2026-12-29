import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";

const ST = { n: 829956.261, e: 815785.4783 };
const TN1 = { n: 830050.3647, e: 815837.952 };
const TN2 = { n: 829839.7968, e: 815720.5359 };
const SC = { n: 829915.7059, e: 815763.3169 };
const CS = { n: 829755.5999, e: 815698.1018 };
const ST2 = { n: 829711.1035, e: 815685.6194 };

function heading(a, b) {
  return Math.atan2(b.n - a.n, b.e - a.e);
}
function deg(r) {
  return ((r * 180) / Math.PI + 360) % 360;
}
function angDiff(a, b) {
  let d = ((a - b + Math.PI) % (2 * Math.PI)) - Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return (d * 180) / Math.PI;
}

const h1 = heading(TN1, ST);
const h2 = heading(ST, TN2);
const h12 = heading(TN1, TN2);
console.log("heading TN1→ST", deg(h1).toFixed(4));
console.log("heading ST→TN2", deg(h2).toFixed(4));
console.log("heading TN1→TN2", deg(h12).toFixed(4));
console.log("Δ(TN1→ST, ST→TN2)", angDiff(h1, h2).toFixed(4), "deg");
console.log("Δ(TN1→ST, TN1→TN2)", angDiff(h1, h12).toFixed(4), "deg");

// Previous CS→ST exit spiral should arrive with heading ≈ h1 or h2
const text = readFileSync(
  new URL("../src/data/tml_alignment.csv", import.meta.url),
  "utf8",
);
const up = parseAlignmentCsv(text).find((a) => a.name === "TML_Up");
const origin = {
  easting: up.points[0].easting,
  northing: up.points[0].northing,
};
const m = buildAlignment(up.name, up.points, 1, origin);

console.log("\n=== Current residuals near hotspot ===");
for (const r of m.residuals) {
  if (r.chainage >= 135850 && r.chainage <= 136250) {
    console.log(r.errorM.toFixed(4), r.type, "@", r.chainage.toFixed(3));
  }
}

console.log("\n=== Elements / end headings ===");
for (const e of m.elements) {
  if (e.s1 < 135850 || e.s0 > 136250) continue;
  const end = m.poseAt(e.s1);
  const start = m.poseAt(e.s0);
  console.log(
    e.label.padEnd(28),
    `${e.s0.toFixed(2)}..${e.s1.toFixed(2)}`,
    `startH=${deg(start.heading).toFixed(2)} endH=${deg(end.heading).toFixed(2)}`,
  );
}

// What heading should entry spiral TS→SC use?
console.log("\nchord ST→SC heading", deg(heading(ST, SC)).toFixed(4));
console.log("sheet common tangent", deg(h2).toFixed(4));
console.log("Δ tangent vs chord ST→SC", angDiff(h2, heading(ST, SC)).toFixed(4));
