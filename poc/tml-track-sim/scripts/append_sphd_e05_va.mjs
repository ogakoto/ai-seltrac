/**
 * Append SPHD_E05 VA (idempotent). Includes HA EQN (1100.461 → E 1100).
 * Run: npx tsx scripts/append_sphd_e05_va.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const path = join(root, "src/data/tml_vertical_alignment.csv");
let text = readFileSync(path, "utf8");
if (/^,SPHD_E05,/m.test(text)) {
  console.log("SPHD_E05 VA already present — skip");
  process.exit(0);
}

const rows = [
  ",SPHD_E05,POB,,741.635,,,,16.838,-0.766,,,",
  ",SPHD_E05,PVC,,992.513,,,,14.917,-0.766,,,",
  ",SPHD_E05,PVI,,1000,,,,14.859,,,,-10000",
  ",SPHD_E05,PVT,,1007.487,,,,14.813,-0.616,,,",
  ",SPHD_E05,EQNBK,,1100.461,,,,,,,,,",
  ",SPHD_E05,EQNAHD,E,1100,,,,,,,,,",
  ",SPHD_E05,PVC,E,1144.58,,,,13.966,-0.616,,,",
  ",SPHD_E05,PVI,E,1150.26,,,,13.931,,,,4000",
  ",SPHD_E05,PVT,E,1155.94,,,,13.888,-0.9,,,",
  ",SPHD_E05,PVC,E,1318.97,,,,12.413,-0.9,,,",
  ",SPHD_E05,PVI,E,1331.48,,,,12.3,,,,-2780",
  ",SPHD_E05,PVT,E,1343.99,,,,12.3,0,,,",
  ",SPHD_E05,PVC,E,2662.5,,,,12.3,0,,,",
  ",SPHD_E05,PVI,E,2675,,,,12.3,,,,-2500",
  ",SPHD_E05,PVT,E,2687.49,,,,12.425,1,,,",
  ",SPHD_E05,PVC,E,2815.27,,,,13.703,1,,,",
  ",SPHD_E05,PVI,E,2827.75,,,,13.828,,,,7000",
  // POE elev/grade snapped to TML_Down tip (join continuity; was 14.932/0.6643)
  ",SPHD_E05,PVT,E,2840.24,,,,13.908,0.6426,,,",
  ",SPHD_E05,POE,E,2994.429,,,,14.899,0.6426,,,",
];

if (!text.endsWith("\n")) text += "\n";
writeFileSync(path, text + rows.join("\n") + "\n");
console.log("appended", rows.length, "SPHD_E05 VA rows (+EQN)");
