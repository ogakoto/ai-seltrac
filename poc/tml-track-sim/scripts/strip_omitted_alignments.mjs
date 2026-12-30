/**
 * Drop omitted-legacy rows from package CSV (exact names + New_TMC_*).
 * Usage: npx tsx scripts/strip_omitted_alignments.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isOmittedLegacyAlignment } from "../src/data/omitLegacyAlignments.ts";

const csvPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "src",
  "data",
  "tml_alignment.csv",
);

function splitCsvLine(line) {
  const cols = [];
  let cur = "";
  let q = false;
  for (const ch of line) {
    if (ch === '"') {
      q = !q;
      continue;
    }
    if (ch === "," && !q) {
      cols.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  cols.push(cur);
  return cols;
}

const text = readFileSync(csvPath, "utf8");
const lines = text.split(/\r?\n/);
const out = [lines[0]];
let dropped = 0;
const droppedNames = new Set();
for (let i = 1; i < lines.length; i++) {
  const line = lines[i];
  if (!line.trim()) continue;
  const name = (splitCsvLine(line)[1] || "").trim();
  if (isOmittedLegacyAlignment(name)) {
    dropped++;
    droppedNames.add(name);
    continue;
  }
  out.push(line);
}
writeFileSync(csvPath, out.join("\n") + "\n", "utf8");
console.log(`dropped rows: ${dropped}; kept data lines: ${out.length - 1}`);
console.log([...droppedNames].sort().join("\n") || "(none)");
