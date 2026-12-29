import { readFileSync, existsSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";

function names(path) {
  if (!existsSync(path)) return null;
  return parseAlignmentCsv(readFileSync(path, "utf8"))
    .map((x) => x.name)
    .sort((a, b) => a.localeCompare(b));
}

const paths = {
  poc: new URL("../src/data/tml_alignment.csv", import.meta.url),
  ealTml: new URL("../../eal-track-sim/src/data/tml_alignment.csv", import.meta.url),
  ealTest: new URL("../../eal-track-sim/src/data/test_alignment.csv", import.meta.url),
  oneDrive1: "C:/Users/Timo/OneDrive/test_alignment.csv",
  oneDrive2: "C:/Users/timothylee/OneDrive/test_alignment.csv",
};

for (const [k, p] of Object.entries(paths)) {
  const n = names(p);
  console.log(k, n ? `${n.length} alignments` : "MISSING", typeof p === "string" ? p : p.pathname);
}

const poc = names(paths.poc);
const test = names(paths.ealTest) || names(paths.oneDrive1) || names(paths.oneDrive2);
if (!poc || !test) {
  console.log("Cannot diff — missing source");
  process.exit(1);
}
const ps = new Set(poc);
const missing = test.filter((n) => !ps.has(n));
const tmc = missing.filter((n) => /TMC|TWD|New_TMC|NEW_TMC/i.test(n));
const nonTmc = missing.filter((n) => !/TMC|TWD|New_TMC|NEW_TMC/i.test(n));
console.log("\n# missing from POC (all)", missing.length);
console.log("# TMC/TWD-like among missing", tmc.length);
console.log(tmc.join("\n") || "(none)");
console.log("\n# NON TMC/TWD missing (to load)", nonTmc.length);
console.log(nonTmc.join("\n") || "(none)");
