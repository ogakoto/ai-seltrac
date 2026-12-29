/**
 * Compare TWW_EMG_SIDING sheet (user-provided) vs CSV / reconstruction / Up tip.
 */
import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import {
  nearestOnTrack,
  tangentSnapToTrack,
} from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

/** From sheet screenshot (INRAIL ALIGNMENT tww3). */
const SHEET = [
  { type: "POB", ch: 459.9985, n: 825534.001679, e: 829279.322961, r: null },
  { type: "PC", ch: 474.6628, n: 825544.345577, e: 829268.928532, r: 1000.0 }, // sheet RC=+1000
  { type: "PT", ch: 506.0685, n: 825566.844482, e: 829247.018798, r: null },
  { type: "PC", ch: 514.6838, n: 825573.110329, e: 829241.105858, r: -2200.0 },
  { type: "PT", ch: 545.2064, n: 825595.163149, e: 829220.003982, r: null },
  { type: "PC", ch: 553.5317, n: 825601.138208, e: 829214.206643, r: 203.277 },
  { type: "PT", ch: 577.6571, n: 825619.408131, e: 829198.472541, r: null },
  // POE not on the visible sheet rows — from CSV only below
];

const rawAll = parseAlignmentCsv(
  readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
);
const raw = rawAll.find((a) => a.name === "TWW_EMG_SIDING");
const { alignments } = normalizeNonMainlineToMainSense(rawAll);
const aln = alignments.find((a) => a.name === "TWW_EMG_SIDING");
const upSrc = alignments.find((a) => a.name === "TML_Up");
const dnSrc = alignments.find((a) => a.name === "TML_Down");
const origin = {
  easting: dnSrc.points[0].easting,
  northing: dnSrc.points[0].northing,
};

console.log("=== Sheet vs CSV (N/E/ch/R) ===");
console.log("i\ttype\tΔch\tΔN\tΔE\tsheetR\tcsvR\tnote");
for (let i = 0; i < Math.max(SHEET.length, raw.points.length); i++) {
  const s = SHEET[i];
  const c = raw.points[i];
  if (!s && c) {
    console.log(
      `${i}\t${c.type}\t(csv only)\tch=${c.chainage.toFixed(4)} N=${c.northing.toFixed(4)} E=${c.easting.toFixed(4)} R=${c.radius ?? "—"}`,
    );
    continue;
  }
  if (s && !c) {
    console.log(`${i}\t${s.type}\t(sheet only)`);
    continue;
  }
  const dCh = c.chainage - s.ch;
  const dN = c.northing - s.n;
  const dE = c.easting - s.e;
  let note = "";
  if (s.r != null && c.radius != null && Math.sign(s.r) !== Math.sign(c.radius)) {
    note = "RADIUS SIGN FLIP vs sheet";
  } else if (s.r != null && c.radius != null && Math.abs(s.r - c.radius) > 0.01) {
    note = `R mismatch sheet ${s.r} csv ${c.radius}`;
  }
  if (Math.abs(dN) > 0.001 || Math.abs(dE) > 0.001 || Math.abs(dCh) > 0.001) {
    note = (note ? note + "; " : "") + "coord/ch delta";
  }
  console.log(
    `${i}\t${c.type}\t${dCh.toFixed(4)}\t${dN.toFixed(6)}\t${dE.toFixed(6)}\t${s.r ?? "—"}\t${c.radius ?? "—"}\t${note || "OK"}`,
  );
}

const model = buildAlignment(aln.name, aln.points, 0.5, origin);
const up = buildAlignment(upSrc.name, upSrc.points, 2, origin);

console.log("\n=== Reconstruction residuals ===");
for (const r of [...model.residuals].sort((a, b) => b.errorM - a.errorM).slice(0, 8)) {
  console.log(
    `  ${r.type}@${r.chainage.toFixed(3)} err=${r.errorM.toFixed(4)}m`,
  );
}
const worst = [...model.residuals].sort((a, b) => b.errorM - a.errorM)[0];
console.log(`  max=${worst?.errorM.toFixed(4) ?? "—"}m`);

function headingDeltaDeg(a, b) {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (Math.abs(d) * 180) / Math.PI;
}

console.log("\n=== Tip poses vs TML_Up ===");
for (const which of ["start", "end"]) {
  const s = which === "start" ? model.sMin : model.sMax;
  const tip = model.poseAt(s);
  const c = which === "start" ? model.controlLocal[0] : model.controlLocal.at(-1);
  const snap = tangentSnapToTrack(up, tip, 120);
  const near = nearestOnTrack(up, tip.x, tip.y);
  console.log(
    `${which} ${c.type}@${c.chainage.toFixed(3)} ` +
      `sep=${snap.dist.toFixed(3)}m dH=${snap.dH.toFixed(2)}° ` +
      `up@${snap.s.toFixed(2)} (sampleNear ${near.dist.toFixed(3)}m)`,
  );
}

// Chord PT→POE vs chainage; heading of stub vs Up
const pts = aln.points;
const pt = pts[pts.length - 2];
const poe = pts[pts.length - 1];
const chord = hypot(poe.easting - pt.easting, poe.northing - pt.northing);
const dCh = poe.chainage - pt.chainage;
const stubAz =
  (Math.atan2(poe.easting - pt.easting, poe.northing - pt.northing) * 180) /
  Math.PI;
console.log("\n=== PT→POE stub (not on sheet table) ===");
console.log(
  `PT@${pt.chainage.toFixed(4)} → POE@${poe.chainage.toFixed(4)} Δch=${dCh.toFixed(3)}m chord=${chord.toFixed(3)}m ratio=${(chord / dCh).toFixed(4)}`,
);
console.log(`  PT N/E ${pt.northing.toFixed(4)}, ${pt.easting.toFixed(4)}`);
console.log(`  POE N/E ${poe.northing.toFixed(4)}, ${poe.easting.toFixed(4)}`);

const midS = 0.5 * (pt.chainage + poe.chainage);
const mid = model.poseAt(midS);
const midSnap = tangentSnapToTrack(up, mid, 120);
const ptPose = model.poseAt(pt.chainage);
const poePose = model.poseAt(poe.chainage);
const ptSnap = tangentSnapToTrack(up, ptPose, 120);
const poeSnap = tangentSnapToTrack(up, poePose, 120);
console.log(
  `  at PT:  sep=${ptSnap.dist.toFixed(3)}m dH=${ptSnap.dH.toFixed(2)}° up@${ptSnap.s.toFixed(2)}`,
);
console.log(
  `  mid stub: sep=${midSnap.dist.toFixed(3)}m dH=${midSnap.dH.toFixed(2)}° up@${midSnap.s.toFixed(2)}`,
);
console.log(
  `  at POE: sep=${poeSnap.dist.toFixed(3)}m dH=${poeSnap.dH.toFixed(2)}° up@${poeSnap.s.toFixed(2)}`,
);

// Walk from PT toward POE — when do we leave Up tangent?
console.log("\n=== Walk PT→POE vs Up (leave shared tangent?) ===");
let lastOn = null;
for (let s = pt.chainage; s <= poe.chainage + 1e-6; s += 0.5) {
  const p = model.poseAt(s);
  const sn = tangentSnapToTrack(up, p, 80);
  const on = sn.dist <= 0.75 && sn.dH <= 1.5;
  if (on) lastOn = { s, ...sn };
  else if (lastOn) {
    console.log(
      `  leaves Up near ch ${s.toFixed(2)} (last on ${lastOn.s.toFixed(2)} sep=${lastOn.dist.toFixed(3)} dH=${lastOn.dH.toFixed(2)})`,
    );
    break;
  }
}
if (lastOn && lastOn.s >= poe.chainage - 0.5) {
  console.log(`  still on Up at POE (sep=${lastOn.dist.toFixed(3)} dH=${lastOn.dH.toFixed(2)})`);
} else if (!lastOn) {
  console.log("  never on Up along PT→POE");
}

// Element-end check: reconstructed PT vs sheet PT
console.log("\n=== Reconstructed control XY vs CSV ===");
for (const c of model.controlLocal) {
  const src = aln.points.find(
    (p) => p.type === c.type && Math.abs(p.chainage - c.chainage) < 0.05,
  );
  if (!src || src.easting == null) continue;
  const lx = src.easting - origin.easting;
  const ly = src.northing - origin.northing;
  const d = hypot(c.x - lx, c.y - ly);
  console.log(
    `  ${c.type}@${c.chainage.toFixed(3)} recon-vs-csv ${d.toFixed(4)}m`,
  );
}

// Sign convention check: if we flip all R to match sheet, does tip improve?
console.log("\n=== What-if: flip radii to match sheet signs ===");
const flipped = {
  name: aln.name,
  points: aln.points.map((p) =>
    p.radius != null && p.radius !== 0 ? { ...p, radius: -p.radius } : { ...p },
  ),
  sheetPoints: aln.sheetPoints,
};
const m2 = buildAlignment(flipped.name, flipped.points, 0.5, origin);
const tip2 = m2.poseAt(m2.sMax);
const snap2 = tangentSnapToTrack(up, tip2, 120);
const worst2 = [...m2.residuals].sort((a, b) => b.errorM - a.errorM)[0];
console.log(
  `  flipped tip sep=${snap2.dist.toFixed(3)}m dH=${snap2.dH.toFixed(2)}° maxResidual=${worst2?.errorM.toFixed(3)}m`,
);
const tip1 = model.poseAt(model.sMax);
const snap1 = tangentSnapToTrack(up, tip1, 120);
console.log(
  `  current tip sep=${snap1.dist.toFixed(3)}m dH=${snap1.dH.toFixed(2)}° maxResidual=${worst?.errorM.toFixed(3)}m`,
);

console.log("\n=== Up controls near tip zone 114900..115300 ===");
for (const c of up.controlLocal) {
  if (c.chainage < 114900 || c.chainage > 115300) continue;
  console.log(`  ${c.type}@${c.chainage.toFixed(2)}`);
}

let best = null;
for (let s = model.sMin; s <= model.sMax; s += 0.25) {
  const p = model.poseAt(s);
  const sn = tangentSnapToTrack(up, p, 100);
  const score = sn.dist + 0.15 * sn.dH;
  if (!best || score < best.score) {
    best = { s, score, dist: sn.dist, dH: sn.dH, upS: sn.s };
  }
}
console.log(
  `\n=== Closest approach along whole siding → Up ===\n` +
    `  via@${best.s.toFixed(2)} sep=${best.dist.toFixed(3)}m dH=${best.dH.toFixed(2)}° up@${best.upS.toFixed(2)}`,
);

const poeP = model.poseAt(model.sMax);
const snP = tangentSnapToTrack(up, poeP, 120);
const upP = up.poseAt(snP.s);
console.log(
  `\n=== POE vs Up foot ===\n` +
    `  Δx=${(poeP.x - upP.x).toFixed(3)}m Δy=${(poeP.y - upP.y).toFixed(3)}m ` +
    `hdgVia=${((poeP.heading * 180) / Math.PI).toFixed(2)}° hdgUp=${((upP.heading * 180) / Math.PI).toFixed(2)}°`,
);
