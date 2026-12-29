import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { tangentSnapToTrack } from "../src/network/trackNetwork.ts";
import { normalizeAngle } from "../src/geometry/math.ts";

const text = readFileSync(
  new URL("../src/data/tml_alignment.csv", import.meta.url),
  "utf8",
);
const parsed = parseAlignmentCsv(text);
const { alignments, reversed, notes } = normalizeNonMainlineToMainSense(parsed);

console.log("=== normalize notes ===");
for (const n of notes) console.log(n);
console.log("reversed:", reversed.join(", ") || "(none)");

const byName = Object.fromEntries(alignments.map((a) => [a.name, a]));
const origin = {
  easting: byName.TML_Down.points[0].easting,
  northing: byName.TML_Down.points[0].northing,
};
const up = buildAlignment("TML_Up", byName.TML_Up.points, 1, origin);
const dn = buildAlignment("TML_Down", byName.TML_Down.points, 1, origin);

function dH(a, b) {
  return (
    Math.min(
      Math.abs(normalizeAngle(a - b)),
      Math.abs(normalizeAngle(a + Math.PI - b)),
    ) *
    (180 / Math.PI)
  );
}

const watch = [
  "TAW_XOVER_MX1A",
  "TAW_XOVER_MX1B",
  "WKS_XOVER_MX4A",
  "HEO_XOVER_MX3",
  "KSR_XOVER_MX19A",
  "KSR_XOVER_MX19B",
  "TMC_TT1",
];

console.log("\n=== tip vs main after normalize ===");
for (const name of watch) {
  const a = byName[name];
  if (!a) continue;
  const m = buildAlignment(name, a.points, 0.5, origin);
  const worst = [...m.residuals].sort((x, y) => y.errorM - x.errorM)[0];
  const tips = [];
  for (const which of ["start", "end"]) {
    const tip = m.poseAt(which === "start" ? m.sMin : m.sMax);
    const su = tangentSnapToTrack(up, tip, 150);
    const sd = tangentSnapToTrack(dn, tip, 150);
    const best = su.dist <= sd.dist ? { ...su, main: "Up" } : { ...sd, main: "Down" };
    const mainP = (best.main === "Up" ? up : dn).poseAt(best.s);
    tips.push(
      `${which}→${best.main}@${best.s.toFixed(0)} d=${(best.dist * 1000).toFixed(0)}mm dH=${dH(tip.heading, mainP.heading).toFixed(2)}°`,
    );
  }
  const radii = a.points.filter((p) => p.radius != null).map((p) => p.radius);
  console.log(
    `${name.padEnd(22)} rev=${reversed.includes(name) ? "Y" : "n"} maxRes=${worst.errorM.toFixed(4)} R=[${radii}] ${tips.join(" | ")}`,
  );
}
