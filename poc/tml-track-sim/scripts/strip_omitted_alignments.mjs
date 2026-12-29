import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const omit = new Set([
  "TMC_TT1_X",
  "TMC_TT2_X",
  "HIK_XOVER_A_X",
  "HIK_XOVER_B_X",
]);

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
for (let i = 1; i < lines.length; i++) {
  const line = lines[i];
  if (!line.trim()) continue;
  const name = (splitCsvLine(line)[1] || "").trim();
  if (omit.has(name)) {
    dropped++;
    continue;
  }
  out.push(line);
}
writeFileSync(csvPath, out.join("\n") + "\n", "utf8");
console.log(`dropped rows: ${dropped}; kept data lines: ${out.length - 1}`);
