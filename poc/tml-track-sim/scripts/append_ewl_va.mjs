/**
 * Append EWL VA sheet rows (idempotent).
 * Run: npx tsx scripts/append_ewl_va.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const path = join(root, "src/data/tml_vertical_alignment.csv");
let text = readFileSync(path, "utf8");
if (text.includes("EWL_KAT_SIDING")) {
  console.log("EWL VA already present — skip");
  process.exit(0);
}

/** Post-walk values (see ANALYSIS EWL KAT / HUH VA). */
const rows = [
  ",EWL_KAT_SIDING,POB,,98189.91,,,,-9.317863,-0.56,,,",
  ",EWL_KAT_SIDING,PVC,,98242.3512,,,,-9.612,-0.56,,,",
  ",EWL_KAT_SIDING,PVI,,98246.2512,,,,-9.633,,,,-3000",
  ",EWL_KAT_SIDING,PVT,,98250.1512,,,,-9.645,-0.3,,,",
  ",EWL_KAT_SIDING,POE,,98522.755,,,,-10.463,-0.3,,,",
  ",EWL_KAT_XOVER,POB,,0,,,,-9.066,-0.56,,,",
  ",EWL_KAT_XOVER,PVC,,86.9610488,,,,-9.553,-0.56,,,",
  ",EWL_KAT_XOVER,PVI,,95.3610488,,,,-9.6,,,,-3000",
  ",EWL_KAT_XOVER,PVT,,103.761052,,,,-9.6,0,,,",
  ",EWL_KAT_XOVER,POE,,144.755,,,,-9.6,0,,,",
  ",EWL_HUH_XOVER_A,POB,,0,,,,0.3205,2.5336,,,",
  ",EWL_HUH_XOVER_A,POE,,48.164732,,,,1.5408,2.5336,,,",
  ",EWL_HUH_XOVER_B,POB,,0.000268,,,,1.5915,2.438,,,",
  ",EWL_HUH_XOVER_B,POE,,48.165,,,,2.7658,2.438,,,",
];

if (!text.endsWith("\n")) text += "\n";
writeFileSync(path, text + rows.join("\n") + "\n");
console.log("appended", rows.length, "EWL VA rows");
