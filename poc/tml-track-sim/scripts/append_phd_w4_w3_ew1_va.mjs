/**
 * Append PHD_W4 / PHD_W3 / PHD_EW1 VA (idempotent).
 * W4/W3: PVI-only → PVC/PVT via L=|R|A/100; POB/POE from HA PC→PT.
 * EW1: POE-only constant −1.4% → POB at HA PC.
 * Run: npx tsx scripts/append_phd_w4_w3_ew1_va.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const path = join(root, "src/data/tml_vertical_alignment.csv");
let text = readFileSync(path, "utf8");
if (/^,PHD_W4,/m.test(text) && /^,PHD_W3,/m.test(text) && /^,PHD_EW1,/m.test(text)) {
  console.log("PHD_W4/W3/EW1 VA already present — skip");
  process.exit(0);
}

const rows = [];

if (!/^,PHD_W4,/m.test(text)) {
  // PVI@1165.975 R=-2000 elev 12.3; −1.4% → 0%; L=28
  rows.push(
    ",PHD_W4,POB,,1109.2177,,,,13.095,-1.4,,,",
    ",PHD_W4,PVC,,1151.975,,,,12.496,-1.4,,,",
    ",PHD_W4,PVI,,1165.975,,,,12.3,,,,-2000",
    ",PHD_W4,PVT,,1179.975,,,,12.3,0,,,",
    ",PHD_W4,POE,,2034.9909,,,,12.3,0,,,",
  );
}

if (!/^,PHD_W3,/m.test(text)) {
  // PVI@1166.215 R=-2000 elev 12.3; −1.4% → 0%; L=28
  rows.push(
    ",PHD_W3,POB,,1075.6725,,,,13.568,-1.4,,,",
    ",PHD_W3,PVC,,1152.215,,,,12.496,-1.4,,,",
    ",PHD_W3,PVI,,1166.215,,,,12.3,,,,-2000",
    ",PHD_W3,PVT,,1180.215,,,,12.3,0,,,",
    ",PHD_W3,POE,,1961.4235,,,,12.3,0,,,",
  );
}

if (!/^,PHD_EW1,/m.test(text)) {
  // POE@1145.920 elev 12.58 / −1.4%; POB at HA PC
  rows.push(
    ",PHD_EW1,POB,,1027.2886,,,,14.241,-1.4,,,",
    ",PHD_EW1,POE,,1145.9203,,,,12.58,-1.4,,,",
  );
}

if (!rows.length) {
  console.log("nothing to append");
  process.exit(0);
}

if (!text.endsWith("\n")) text += "\n";
writeFileSync(path, text + rows.join("\n") + "\n");
console.log("appended", rows.length, "PHD_W4/W3/EW1 VA rows");
