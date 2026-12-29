import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";

const names = process.argv.slice(2);
const { alignments } = normalizeNonMainlineToMainSense(
  parseAlignmentCsv(readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8")),
);
for (const n of names) {
  const a = alignments.find((x) => x.name === n);
  if (!a) {
    console.log(n, "MISSING");
    continue;
  }
  const p0 = a.points[0];
  const p1 = a.points[a.points.length - 1];
  console.log(
    `\n${n} pts=${a.points.length} ch ${p0.chainage.toFixed(2)}..${p1.chainage.toFixed(2)}`,
  );
  for (let i = 0; i < a.points.length; i++) {
    const p = a.points[i];
    console.log(
      `  ${i} ${p.type} ch=${p.chainage.toFixed(2)}${p.radius != null ? ` R=${p.radius}` : ""}`,
    );
  }
}
