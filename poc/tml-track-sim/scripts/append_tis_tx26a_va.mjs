/**
 * Append TIS_Pocket_Track_TX26A VA (idempotent).
 * Orphan PVI grade break: sheet POB grade blank → fill 0 so back tangent
 * stays flat (elev POB=PVI=24); ahead grade −0.3103 on PVI.
 * Run: npx tsx scripts/append_tis_tx26a_va.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const path = join(root, "src/data/tml_vertical_alignment.csv");
let text = readFileSync(path, "utf8");
if (/^,TIS_Pocket_Track_TX26A,/m.test(text)) {
  console.log("TIS_Pocket_Track_TX26A VA already present — skip");
  process.exit(0);
}

const rows = [
  ",TIS_Pocket_Track_TX26A,POB,,0,,,,24,0,,,",
  ",TIS_Pocket_Track_TX26A,PVI,,71.0866,,,,24,-0.3103,,,",
  ",TIS_Pocket_Track_TX26A,POE,,174.20354,,,,23.68,,,,",
];

if (!text.endsWith("\n")) text += "\n";
writeFileSync(path, text + rows.join("\n") + "\n");
console.log("appended", rows.length, "TIS_Pocket_Track_TX26A VA rows (POB grade 0 fill)");
