import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { tangentSnapToTrack } from "../src/network/trackNetwork.ts";
import { normalizeAngle } from "../src/geometry/math.ts";

const text = readFileSync(
  new URL("../src/data/tml_alignment.csv", import.meta.url),
  "utf8",
);
const alignments = parseAlignmentCsv(text);
const byName = Object.fromEntries(alignments.map((a) => [a.name, a]));
const origin = {
  easting: byName.TML_Down.points[0].easting,
  northing: byName.TML_Down.points[0].northing,
};
const up = buildAlignment("TML_Up", byName.TML_Up.points, 1, origin);
const dn = buildAlignment("TML_Down", byName.TML_Down.points, 1, origin);

function deg(r) {
  return ((r * 180) / Math.PI + 360) % 360;
}
function dH(a, b) {
  return Math.min(
    (Math.abs(normalizeAngle(a - b)) * 180) / Math.PI,
    (Math.abs(normalizeAngle(a + Math.PI - b)) * 180) / Math.PI,
  );
}

const names = [
  "TAW_XOVER_MX1A",
  "TAW_XOVER_MX1B",
  "TWW_EMG_SIDING",
  "TMC_TT1",
  "KSR_XOVER_MX19A",
  "HEO_XOVER_MX3",
];

for (const name of names) {
  const a = byName[name];
  if (!a) continue;
  const m = buildAlignment(name, a.points, 0.25, origin);
  console.log(`\n=== ${name} ===`);
  console.log("types:", a.points.map((p) => `${p.type}@${p.chainage.toFixed(2)}`).join(" → "));
  for (const which of ["start", "end"]) {
    const tip = m.poseAt(which === "start" ? m.sMin : m.sMax);
    const snapUp = tangentSnapToTrack(up, tip, 150);
    const snapDn = tangentSnapToTrack(dn, tip, 150);
    const best = snapUp.dist <= snapDn.dist ? { ...snapUp, main: "Up" } : { ...snapDn, main: "Down" };
    const mainP = (best.main === "Up" ? up : dn).poseAt(best.s);
    console.log(
      `  ${which}: tipH=${deg(tip.heading).toFixed(2)} main(${best.main})H=${deg(mainP.heading).toFixed(2)} ` +
        `dH=${dH(tip.heading, mainP.heading).toFixed(2)}° sep=${(best.dist * 1000).toFixed(1)}mm ` +
        `@${best.s.toFixed(2)}`,
    );
  }
  // Compare first-arc start heading: chord vs chord-bisector vs tip
  const p0 = a.points[0];
  const p1 = a.points[1];
  if (p0 && p1 && p0.radius != null) {
    const chordH = Math.atan2(p1.northing - p0.northing, p1.easting - p0.easting);
    const ds = p1.chainage - p0.chainage;
    const kappa = Math.sign(p0.radius) / Math.abs(p0.radius);
    const bisectorH = normalizeAngle(chordH - (kappa * ds) / 2);
    const el0 = m.elements[0];
    console.log(
      `  first ${p0.type}→${p1.type}: chordH=${deg(chordH).toFixed(2)} bisectorH=${deg(bisectorH).toFixed(2)} ` +
        `usedStartH=${deg(el0.start.heading).toFixed(2)} Δ(chord,used)=${dH(chordH, el0.start.heading).toFixed(2)}°`,
    );
  }
}
