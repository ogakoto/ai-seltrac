import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseVerticalAlignmentCsv } from "../src/data/parseVerticalAlignmentCsv.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const va = parseVerticalAlignmentCsv(
  readFileSync(join(root, "src/data/tml_vertical_alignment.csv"), "utf8"),
);

function dumpOrphans(name) {
  const a = va.find((x) => x.name === name);
  const geom = a.sheetPoints.filter((p) =>
    ["POB", "POE", "PVC", "PVI", "PVT"].includes(p.type),
  );
  console.log(`\n==== ${name} ====`);
  for (let i = 0; i < geom.length; i++) {
    const p = geom[i];
    const prev = geom[i - 1];
    const next = geom[i + 1];
    if (p.type !== "PVI") continue;
    if (prev?.type === "PVC" && next?.type === "PVT") continue;
    console.log("ORPHAN", {
      prefix: p.chainagePrefix,
      ch: p.rawChainage,
      orig: p.originalChainage,
      elev: p.elevation,
      R: p.radius,
      K: p.kValue ?? p.calculatedKValue,
    });
    for (let j = Math.max(0, i - 3); j <= Math.min(geom.length - 1, i + 3); j++) {
      const q = geom[j];
      console.log(
        [
          j === i ? ">" : " ",
          q.type,
          q.chainagePrefix ?? "",
          (q.rawChainage ?? 0).toFixed(3),
          "orig",
          q.originalChainage ?? "—",
          "z",
          q.elevation,
          "g",
          q.gradePercent ?? "",
          "R",
          q.radius ?? "",
        ].join(" "),
      );
    }
  }
}

dumpOrphans("TML_Up");
dumpOrphans("TML_Down");
