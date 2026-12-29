import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";

const text = readFileSync(
  new URL("../src/data/tml_alignment.csv", import.meta.url),
  "utf8",
);
const als = parseAlignmentCsv(text);
for (const name of ["TML_Up", "TML_Down"]) {
  const a = als.find((x) => x.name === name);
  const m = buildAlignment(a.name, a.points, 2, {
    easting: a.points[0].easting,
    northing: a.points[0].northing,
  });
  const bad = [...m.residuals].sort((x, y) => y.errorM - x.errorM).slice(0, 8);
  console.log(name, "max", bad[0].errorM.toFixed(4) + "m");
  for (const r of bad) {
    console.log(" ", r.errorM.toFixed(4), r.type, "@", r.chainage.toFixed(2));
  }
}
