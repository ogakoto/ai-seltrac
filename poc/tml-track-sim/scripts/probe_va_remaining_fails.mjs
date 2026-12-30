import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseVerticalAlignmentCsv } from "../src/data/parseVerticalAlignmentCsv.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const va = parseVerticalAlignmentCsv(
  readFileSync(join(root, "src/data/tml_vertical_alignment.csv"), "utf8"),
);

const targets = [
  ["TML_Down", 114262.21],
  ["TML_Down", 115101.432],
  ["TML_Down", 115217.199],
  ["TML_Up", 109910.0],
  ["TML_Up", 114262.037],
  ["TML_Up", 114470.773],
  ["TML_Up", 114533.952],
];

for (const [name, ch] of targets) {
  const aln = va.find((a) => a.name === name);
  const pvi = aln.points.find(
    (p) => p.type === "PVI" && Math.abs((p.rawChainage ?? 0) - ch) < 0.05,
  );
  const i = aln.points.indexOf(pvi);
  const pvc = aln.points[i - 1];
  const pvt = aln.points[i + 1];
  const g1 = pvc.gradePercent;
  const g2 = pvt.gradePercent;
  const A = Math.abs(g2 - g1);
  const L = pvt.chainage - pvc.chainage;
  const R = pvi.radius;
  const LfromR = (Math.abs(R) * A) / 100;
  // elev residual of PVI on each sheet-grade line through PVC / PVT
  const zBack = pvc.elevation + (g1 / 100) * (pvi.chainage - pvc.chainage);
  const zAhead = pvt.elevation + (g2 / 100) * (pvi.chainage - pvt.chainage);
  const dZback = pvi.elevation - zBack;
  const dZahead = pvi.elevation - zAhead;
  console.log(
    [
      name,
      pvi.chainagePrefix ?? "",
      (pvi.rawChainage ?? 0).toFixed(3),
      `A=${A.toFixed(4)}`,
      `R=${R}`,
      `L=${L.toFixed(2)}`,
      `LfromR=${LfromR.toFixed(2)}`,
      `dZ_back=${dZback.toFixed(4)}`,
      `dZ_ahead=${dZahead.toFixed(4)}`,
      Math.abs(dZback) < 0.02 && Math.abs(dZahead) < 0.02
        ? "PVI_ON_BOTH_TANGENTS"
        : "REAL_CONFLICT",
    ].join(" | "),
  );
}
