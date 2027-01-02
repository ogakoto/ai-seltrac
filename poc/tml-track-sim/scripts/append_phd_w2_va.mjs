/**
 * Append PHD_W2 VA (idempotent).
 * Run: npx tsx scripts/append_phd_w2_va.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const path = join(root, "src/data/tml_vertical_alignment.csv");
let text = readFileSync(path, "utf8");
if (/^,PHD_W2,/m.test(text)) {
  console.log("PHD_W2 VA already present — skip");
  process.exit(0);
}

const rows = [
  ",PHD_W2,POB,,1893.8657,,,,12.3,0,,,",
  ",PHD_W2,PVC,,2542.5725,,,,12.3,0,,,",
  ",PHD_W2,PVI,,2576.6222,,,,12.3,,,,-10000",
  ",PHD_W2,PVT,,2610.6711,,,,12.532,0.681,,,",
  ",PHD_W2,POE,,2681.829,,,,13.016,0.681,,,",
];

if (!text.endsWith("\n")) text += "\n";
writeFileSync(path, text + rows.join("\n") + "\n");
console.log("appended", rows.length, "PHD_W2 VA rows");
