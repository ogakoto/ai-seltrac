/**
 * Expand tml_alignment.csv from a full test_alignment.csv:
 * keep current POC rows + any missing alignments that are NOT legacy omitted.
 * Tai Wai Depot plain TMC_* is skipped unless --include-depot.
 * New_TMC_* stays omitted (parked for a later pass).
 *
 * Usage:
 *   npx tsx scripts/expand_from_source.mjs <path-to-full-csv> [--write]
 *   npx tsx scripts/expand_from_source.mjs <path-to-full-csv> --include-depot [--write]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import {
  OMITTED_LEGACY_ALIGNMENTS,
  isOmittedLegacyAlignment,
} from "../src/data/omitLegacyAlignments.ts";

const srcPath = process.argv[2];
const doWrite = process.argv.includes("--write");
const includeDepot = process.argv.includes("--include-depot");
if (!srcPath) {
  console.error(
    "Usage: expand_from_source.mjs <full.csv> [--include-depot] [--write]",
  );
  process.exit(1);
}

const pocPath = new URL("../src/data/tml_alignment.csv", import.meta.url);
const pocText = readFileSync(pocPath, "utf8");
const srcText = readFileSync(srcPath, "utf8");

const pocNames = new Set(parseAlignmentCsv(pocText).map((a) => a.name));
const srcAll = parseAlignmentCsv(srcText); // already drops OMITTED_LEGACY

function isTaiWaiDepot(name) {
  // Plain TMC / TWD only — New_TMC_* is always omitted.
  return /^(TWD_|TMC_)/i.test(name) && !isOmittedLegacyAlignment(name);
}

const srcNames = srcAll.map((a) => a.name).sort((a, b) => a.localeCompare(b));
const missing = srcNames.filter((n) => !pocNames.has(n));
const depotMissing = missing.filter(isTaiWaiDepot);
const loadMissing = includeDepot
  ? missing
  : missing.filter((n) => !isTaiWaiDepot(n));

console.log("# source alignments (after legacy omit)", srcNames.length);
console.log("# already in POC", pocNames.size);
console.log("# missing total", missing.length);
console.log(
  `# Tai Wai Depot missing (${includeDepot ? "LOAD" : "skip"})`,
  depotMissing.length,
);
console.log(depotMissing.join("\n") || "(none)");
console.log("\n# missing to load", loadMissing.length);
console.log(loadMissing.join("\n") || "(none)");

const keep = new Set([...pocNames, ...loadMissing]);
for (const n of [...keep]) {
  if (isOmittedLegacyAlignment(n)) keep.delete(n);
}
for (const n of OMITTED_LEGACY_ALIGNMENTS) keep.delete(n);

// Rewrite from source rows so newly added alignments have full geometry
const lines = srcText.split(/\r?\n/);
const header = lines[0];
const out = [header];
let keptRows = 0;
for (let i = 1; i < lines.length; i++) {
  const line = lines[i];
  if (!line.trim()) continue;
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
  const name = (cols[1] || "").trim();
  if (!keep.has(name)) continue;
  out.push(line);
  keptRows++;
}

const outText = out.join("\n") + "\n";
const outNames = parseAlignmentCsv(outText).map((a) => a.name);
console.log("\n# output alignments", outNames.length);
console.log("# output data rows", keptRows);
console.log(
  "# newly included",
  outNames.filter((n) => !pocNames.has(n)).join("\n") || "(none)",
);

if (doWrite) {
  writeFileSync(pocPath, outText, "utf8");
  console.log("\nWrote", pocPath.pathname || pocPath);
}
