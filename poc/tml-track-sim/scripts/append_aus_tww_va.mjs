/**
 * Append AUS / TWW VA rows (idempotent). LOOP PVI 405→415 (sheet typo).
 * Run: npx tsx scripts/append_aus_tww_va.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const path = join(root, "src/data/tml_vertical_alignment.csv");
let text = readFileSync(path, "utf8");
if (text.includes("TWW_LOOP_TRACK") && text.includes("AUS_POCKET_TRACK,")) {
  // AUS_POCKET may appear in comments; require LOOP as marker
  if (/^,AUS_POCKET_TRACK,/m.test(text) && /,TWW_LOOP_TRACK,/m.test(text)) {
    console.log("AUS/TWW VA already present — skip");
    process.exit(0);
  }
}

const rows = [
  ",AUS_POCKET_TRACK,POB,,0,,,,-11.706,0.3,,,",
  ",AUS_POCKET_TRACK,POE,,417.3774,,,,-10.453,0.3,,,",
  ",TWW_LOOP_TRACK,POB,,0,,,,-12.331,1.833,,,",
  ",TWW_LOOP_TRACK,PVC,,24.79,,,,-11.877,1.833,,,",
  ",TWW_LOOP_TRACK,PVI,,30,,,,-11.781,,,,80000",
  ",TWW_LOOP_TRACK,PVT,,35.21,,,,-11.686,1.82,,,",
  ",TWW_LOOP_TRACK,PVC,,58.619,,,,-11.26,1.82,,,",
  ",TWW_LOOP_TRACK,PVI,,121.798,,,,-10.11,,,,6700",
  ",TWW_LOOP_TRACK,PVT,,184.988,,,,-10.152,-0.06,,,",
  ",TWW_LOOP_TRACK,PVC,,201.99527,,,,-10.163,-0.06,,,",
  ",TWW_LOOP_TRACK,PVI,,205,,,,-10.165,,,,-10000",
  ",TWW_LOOP_TRACK,PVT,,208.00474,,,,-10.165,0,,,",
  ",TWW_LOOP_TRACK,PVC,,412.40709,,,,-10.165,0,,,",
  // Sheet had PVI@405 (before PVC) — midpoint of PVC/PVT is 415.000
  ",TWW_LOOP_TRACK,PVI,,415,,,,-10.165,,,,-6000",
  ",TWW_LOOP_TRACK,PVT,,417.59291,,,,-10.163,0.086,,,",
  ",TWW_LOOP_TRACK,PVC,,438.06138,,,,-10.145,0.086,,,",
  ",TWW_LOOP_TRACK,PVI,,472.85,,,,-10.115,,,,4700",
  ",TWW_LOOP_TRACK,PVT,,507.63525,,,,-10.6,-1.394,,,",
  ",TWW_LOOP_TRACK,PVC,,583.20361,,,,-11.653,-1.394,,,",
  ",TWW_LOOP_TRACK,PVI,,602.608,,,,-11.924,,,,-5000",
  ",TWW_LOOP_TRACK,PVT,,622.01391,,,,-12.044,-0.618,,,",
  ",TWW_LOOP_TRACK,POE,,675.915,,,,-12.377,-0.618,,,",
  ",TWW_EMG_SIDING,POB,,459.9985,,,,-10.75,0,,,",
  ",TWW_EMG_SIDING,PVC,,480.35955,,,,-10.75,0,,,",
  ",TWW_EMG_SIDING,PVI,,484.3607,,,,-10.75,,,,-2000",
  ",TWW_EMG_SIDING,PVT,,488.36182,,,,-10.734,0.4,,,",
  ",TWW_EMG_SIDING,PVC,,492.86444,,,,-10.716,0.4,,,",
  ",TWW_EMG_SIDING,PVI,,510.803,,,,-10.644,,,,2000",
  ",TWW_EMG_SIDING,PVT,,528.73996,,,,-10.894,-1.394,,,",
  ",TWW_EMG_SIDING,POE,,577.6571,,,,-11.576,-1.394,,,",
];

if (!text.endsWith("\n")) text += "\n";
writeFileSync(path, text + rows.join("\n") + "\n");
console.log("appended", rows.length, "AUS/TWW VA rows (LOOP PVI 405→415)");
