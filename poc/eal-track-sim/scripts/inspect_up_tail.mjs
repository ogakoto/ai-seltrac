import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";

const text = readFileSync("C:/Users/Timo/OneDrive/test_alignment.csv", "utf8");
const up = parseAlignmentCsv(text).find((a) => a.name === "TML_Up");
const origin = {
  easting: up.points[0].easting,
  northing: up.points[0].northing,
};
const m = buildAlignment(up.name, up.points, 2, origin);
console.log("=== Control + elements near 135900..136300 ===");
for (const p of up.points) {
  if (p.chainage < 135900 || p.chainage > 136300) continue;
  console.log(
    `  ${p.type} ch=${p.chainage.toFixed(3)} R=${p.radius ?? ""} Sp=${p.spiralLength ?? ""} ` +
      `N=${p.northing.toFixed(3)} E=${p.easting.toFixed(3)} cN=${p.circleNorthing ?? ""} cE=${p.circleEasting ?? ""}`,
  );
}
for (const e of m.elements) {
  if (e.s1 < 135900 || e.s0 > 136300) continue;
  const r = m.residuals.find((x) => Math.abs(x.chainage - e.s1) < 1e-6);
  console.log(
    `  ${e.kind} ${e.s0.toFixed(2)}..${e.s1.toFixed(2)} R=${e.radius} err=${r?.errorM.toFixed(4) ?? "?"}`,
  );
}
console.log("\nmax residual", Math.max(...m.residuals.map((r) => r.errorM)));
