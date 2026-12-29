import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { hypot, normalizeAngle } from "../src/geometry/math.ts";

const text = readFileSync("C:/Users/Timo/OneDrive/test_alignment.csv", "utf8");
const up = parseAlignmentCsv(text).find((a) => a.name === "TML_Up");
const origin = {
  easting: up.points[0].easting,
  northing: up.points[0].northing,
};
const m = buildAlignment(up.name, up.points, 1, origin);

// Walk residuals around the hotspot with incoming heading
console.log("=== Element-by-element around PT/PC/CS ===");
for (const e of m.elements) {
  if (e.s0 < 86200 || e.s0 > 87800) continue;
  const end = m.poseAt(e.s1);
  const ctrl = up.points.find((p) => Math.abs(p.chainage - e.s1) < 1e-4);
  const err = ctrl
    ? hypot(end.x - (ctrl.easting - origin.easting), end.y - (ctrl.northing - origin.northing))
    : NaN;
  // residual stored uses snap-to-sheet, recompute pure integrate error from element start
  console.log(
    `${e.label.padEnd(28)} ${e.s0.toFixed(2)}..${e.s1.toFixed(2)} ` +
      `R=${e.radius} κ=${e.kappa ?? `${e.kappa0}->${e.kappa1}`} ` +
      `endH=${((end.heading * 180) / Math.PI).toFixed(2)}° sheetErr≈${err.toFixed(3)}`,
  );
}

const res = m.residuals.filter((r) => r.chainage >= 86200 && r.chainage <= 87800);
console.log("\nStored residuals:");
for (const r of res) console.log(`  ${r.errorM.toFixed(4)}  ${r.type} @${r.chainage}`);

// Check: if we force heading at PC from chord to CS with correct curvature hand
const pc = up.points.find((p) => p.type === "PC" && Math.abs(p.chainage - 86724.589) < 0.01);
const cs = up.points.find((p) => p.type === "CS" && Math.abs(p.chainage - 87029.604) < 0.01);
const R = 1470;
const ds = cs.chainage - pc.chainage;
const chord = hypot(cs.easting - pc.easting, cs.northing - pc.northing);
const theta = ds / R;
const expectedChord = 2 * R * Math.sin(theta / 2);
console.log("\nPC→CS geometry check:");
console.log({ ds, chord, expectedChord, thetaDeg: (theta * 180) / Math.PI });

// Find which residual cascade recovers (where error drops)
console.log("\n=== All residuals > 1m with neighbors ===");
for (let i = 0; i < m.residuals.length; i++) {
  const r = m.residuals[i];
  if (r.errorM < 1) continue;
  const prev = m.residuals[i - 1];
  console.log(
    `  ${r.errorM.toFixed(3)}m ${r.type} @${r.chainage.toFixed(2)} ` +
      `(prev ${prev ? prev.errorM.toFixed(3) + "m " + prev.type : "—"})`,
  );
}

// Up/Down overlap zone detail at ~100k
console.log("\n=== Control points Up & Down near ch 99800..101100 ===");
for (const name of ["TML_Up", "TML_Down"]) {
  const a = parseAlignmentCsv(text).find((x) => x.name === name);
  console.log(name);
  for (const p of a.points) {
    if (p.chainage < 99800 || p.chainage > 101100) continue;
    console.log(
      `  ${p.type} ${p.chainage.toFixed(2)} N=${p.northing.toFixed(3)} E=${p.easting.toFixed(3)} R=${p.radius ?? ""}`,
    );
  }
}
