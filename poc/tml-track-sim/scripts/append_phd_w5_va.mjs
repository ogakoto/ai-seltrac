/**
 * Append PHD_W5 VA (idempotent).
 * Sheet gave PVI only; rebuild PVC/PVT with L=|R|A/100 (symmetric about PVI).
 * POB/POE from HA PC→PT; approach/exit grades from PVI limbs.
 * Run: npx tsx scripts/append_phd_w5_va.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const path = join(root, "src/data/tml_vertical_alignment.csv");
let text = readFileSync(path, "utf8");
if (/^,PHD_W5,/m.test(text)) {
  console.log("PHD_W5 VA already present — skip");
  process.exit(0);
}

// PVI1: ch 965.361 R=1000 elev 15.097 g −0.765 → −1.4
// PVI2: ch 1165.739 R=−2000 elev 12.300 g −1.4 → 0
const rows = [
  ",PHD_W5,POB,,914.1631,,,,15.489,-0.765,,,",
  ",PHD_W5,PVC,,962.186,,,,15.121,-0.765,,,",
  ",PHD_W5,PVI,,965.361,,,,15.097,,,,1000",
  ",PHD_W5,PVT,,968.536,,,,15.053,-1.4,,,",
  ",PHD_W5,PVC,,1151.739,,,,12.496,-1.4,,,",
  ",PHD_W5,PVI,,1165.739,,,,12.3,,,,-2000",
  ",PHD_W5,PVT,,1179.739,,,,12.3,0,,,",
  ",PHD_W5,POE,,2002.5553,,,,12.3,0,,,",
];

if (!text.endsWith("\n")) text += "\n";
writeFileSync(path, text + rows.join("\n") + "\n");
console.log("appended", rows.length, "PHD_W5 VA rows (PVC/PVT from PVI L=|R|A/100)");
