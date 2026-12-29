import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { tangentSnapToTrack } from "../src/network/trackNetwork.ts";
import { hypot, normalizeAngle } from "../src/geometry/math.ts";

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

function analyze(name, flip = false) {
  const src = byName[name];
  const points = src.points.map((p) => {
    if (!flip || p.radius == null) return { ...p };
    return { ...p, radius: -p.radius };
  });
  const m = buildAlignment(name + (flip ? "_flip" : ""), points, 0.25, origin);
  const worst = [...m.residuals].sort((a, b) => b.errorM - a.errorM)[0];

  console.log(`\n=== ${name}${flip ? " (R signs flipped)" : " (sheet)"} ===`);
  for (const p of points) {
    console.log(
      `  ${p.type} ch=${p.chainage.toFixed(3)} R=${p.radius ?? "—"} N=${p.northing.toFixed(3)} E=${p.easting.toFixed(3)}`,
    );
  }
  console.log(
    `  maxRes=${worst.errorM.toFixed(4)}m at ${worst.type}@${worst.chainage.toFixed(2)}`,
  );

  // Handedness of each arc from sheet XY vs signed R
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (!(a.type === "PC" && b.type === "PT")) continue;
    const R = a.radius;
    if (R == null) continue;
    const ds = b.chainage - a.chainage;
    const chord = {
      x: b.easting - a.easting,
      y: b.northing - a.northing,
    };
    const chordH = Math.atan2(chord.y, chord.x);
    const kappa = Math.sign(R) / Math.abs(R);
    const startH = normalizeAngle(chordH - (kappa * ds) / 2);
    // Midpoint of chord vs arc bulge: sample mid of reconstructed element
    const el = m.elements.find(
      (e) => Math.abs(e.s0 - a.chainage) < 1e-6 && Math.abs(e.s1 - b.chainage) < 1e-6,
    );
    const mid = m.poseAt((a.chainage + b.chainage) / 2);
    const midChord = {
      e: (a.easting + b.easting) / 2,
      n: (a.northing + b.northing) / 2,
    };
    // Lateral of mid pose from chord (left positive of travel chordH)
    const tx = Math.cos(chordH);
    const ty = Math.sin(chordH);
    const mx = mid.x - (a.easting - origin.easting);
    const my = mid.y - (a.northing - origin.northing);
    // mid in world local already; chord mid local:
    const cxe = midChord.e - origin.easting;
    const cyn = midChord.n - origin.northing;
    const lat = (mx - cxe) * -ty + (my - cyn) * tx; // left of chord direction
    console.log(
      `  arc ${a.chainage.toFixed(2)}→${b.chainage.toFixed(2)} R=${R} ` +
        `startH=${deg(startH).toFixed(2)} bulgeLat=${lat.toFixed(3)}m ` +
        `(+left of chord / sheet +R=CCW left)`,
    );
  }

  for (const which of ["start", "end"]) {
    const tip = m.poseAt(which === "start" ? m.sMin : m.sMax);
    const snapUp = tangentSnapToTrack(up, tip, 150);
    const snapDn = tangentSnapToTrack(dn, tip, 150);
    const best =
      snapUp.dist <= snapDn.dist
        ? { ...snapUp, main: "Up", track: up }
        : { ...snapDn, main: "Down", track: dn };
    const mainP = best.track.poseAt(best.s);
    // Also compare to opposite main (scissors)
    const other =
      best.main === "Up"
        ? { ...snapDn, main: "Down", track: dn }
        : { ...snapUp, main: "Up", track: up };
    const otherP = other.track.poseAt(other.s);
    console.log(
      `  ${which}: tipH=${deg(tip.heading).toFixed(2)} ` +
        `→${best.main} dH=${dH(tip.heading, mainP.heading).toFixed(2)}° sep=${(best.dist * 1000).toFixed(1)}mm | ` +
        `alt→${other.main} dH=${dH(tip.heading, otherP.heading).toFixed(2)}° sep=${(other.dist * 1000).toFixed(1)}mm`,
    );
  }

  // Tip heading continuity along via (start vs end should match for reverse curve pair if equal angles)
  const h0 = m.poseAt(m.sMin).heading;
  const h1 = m.poseAt(m.sMax).heading;
  console.log(
    `  tip heading start→end Δ=${dH(h0, h1).toFixed(4)}° (same=${dH(h0, h1) < 1e-3})`,
  );
}

for (const name of ["TAW_XOVER_MX1A", "TAW_XOVER_MX1B"]) {
  analyze(name, false);
  analyze(name, true);
}

// Compare A vs B as a scissors pair: do sheet signs make opposing reverse curves?
console.log("\n=== Scissors pairing check (sheet signs) ===");
for (const name of ["TAW_XOVER_MX1A", "TAW_XOVER_MX1B"]) {
  const rs = byName[name].points.filter((p) => p.radius != null).map((p) => p.radius);
  console.log(name, "radii in order", rs);
}
