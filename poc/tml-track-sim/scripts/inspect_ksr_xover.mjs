import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { hypot, normalizeAngle } from "../src/geometry/math.ts";

function splitCsvLine(line) {
  const out = [];
  let cur = "";
  let q = false;
  for (const ch of line) {
    if (ch === '"') {
      q = !q;
      continue;
    }
    if (ch === "," && !q) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

const text = readFileSync(
  new URL("../src/data/tml_alignment.csv", import.meta.url),
  "utf8",
);
const lines = text.split(/\r?\n/).filter(Boolean);
const hdr = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
const idx = (n) => hdr.indexOf(n);

const cols = {
  name: idx("alignment name"),
  type: idx("point type"),
  pref: idx("chainage prefix"),
  ch: idx("chainage"),
  n: idx("northing"),
  e: idx("easting"),
  sp: idx("sprial length") >= 0 ? idx("sprial length") : idx("spiral length"),
  r: idx("radius"),
  cy: idx("circle center y"),
  cx: idx("circle center x"),
  tn1: idx("tangent northing 1"),
  te1: idx("tangent easting 1"),
  tn2: idx("tangent northing 2"),
  te2: idx("tangent easting 2"),
};

console.log("=== Raw CSV rows KSR_XOVER_MX19A ===");
for (let i = 1; i < lines.length; i++) {
  const c = splitCsvLine(lines[i]);
  if ((c[cols.name] || "").trim() !== "KSR_XOVER_MX19A") continue;
  console.log({
    type: c[cols.type],
    pref: c[cols.pref],
    ch: c[cols.ch],
    N: c[cols.n],
    E: c[cols.e],
    Sp: c[cols.sp],
    R: c[cols.r],
    cN: c[cols.cy],
    cE: c[cols.cx],
    TN1: c[cols.tn1],
    TE1: c[cols.te1],
    TN2: c[cols.tn2],
    TE2: c[cols.te2],
  });
}

const als = parseAlignmentCsv(text);
const via = als.find((a) => a.name === "KSR_XOVER_MX19A");
console.log("\n=== Parsed points ===");
for (const p of via.points) {
  console.log({
    type: p.type,
    ch: p.chainage,
    N: p.northing,
    E: p.easting,
    R: p.radius,
    Sp: p.spiralLength,
    cN: p.circleNorthing,
    cE: p.circleEasting,
    t1: p.tangentNorthing1 && [p.tangentNorthing1, p.tangentEasting1],
    t2: p.tangentNorthing2 && [p.tangentNorthing2, p.tangentEasting2],
  });
}

const origin = {
  easting: via.points[0].easting,
  northing: via.points[0].northing,
};
const m = buildAlignment(via.name, via.points, 0.25, origin);

console.log("\n=== Elements ===");
for (const e of m.elements) {
  console.log({
    label: e.label,
    kind: e.kind,
    s0: e.s0,
    s1: e.s1,
    L: e.length,
    R: e.radius,
    kappa: e.kappa,
    kappa0: e.kappa0,
    kappa1: e.kappa1,
    startH: ((e.start.heading * 180) / Math.PI).toFixed(3),
  });
}

console.log("\n=== Residuals ===");
for (const r of m.residuals) {
  console.log(r.errorM.toFixed(4) + "m", r.type, "@", r.chainage);
}

console.log("\n=== Chord vs chainage / circle geometry for first segments ===");
for (let i = 0; i < via.points.length - 1; i++) {
  const a = via.points[i];
  const b = via.points[i + 1];
  const dxy = hypot(b.easting - a.easting, b.northing - a.northing);
  const dch = b.chainage - a.chainage;
  const chordH = Math.atan2(b.northing - a.northing, b.easting - a.easting);
  console.log(
    `${a.type}→${b.type} dch=${dch.toFixed(3)} dxy=${dxy.toFixed(3)} ratio=${(dxy / dch).toFixed(4)} chordH=${((chordH * 180) / Math.PI).toFixed(2)}`,
  );
  if (a.circleEasting != null && a.radius != null) {
    const r0 = hypot(a.easting - a.circleEasting, a.northing - a.circleNorthing);
    const r1 = hypot(b.easting - a.circleEasting, b.northing - a.circleNorthing);
    console.log(
      `  circle centre vs |R|=${Math.abs(a.radius)}: r(a)=${r0.toFixed(3)} r(b)=${r1.toFixed(3)}`,
    );
  }
}

// Compare integrated end of first element vs sheet PT/next
console.log("\n=== First element end vs sheet ===");
const e0 = m.elements[0];
const end = m.poseAt(e0.s1);
const sheet = via.points[1];
console.log("integrated", { x: end.x, y: end.y, h: end.heading });
console.log("sheet local", {
  x: sheet.easting - origin.easting,
  y: sheet.northing - origin.northing,
});
console.log(
  "err",
  hypot(
    end.x - (sheet.easting - origin.easting),
    end.y - (sheet.northing - origin.northing),
  ),
);

// How is PC→PT classified?
console.log("\nPoint sequence types:", via.points.map((p) => p.type).join(" → "));
