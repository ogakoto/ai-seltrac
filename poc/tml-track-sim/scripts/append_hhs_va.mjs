/**
 * Append HHS VA sheet rows to tml_vertical_alignment.csv (idempotent).
 * Run: npx tsx scripts/append_hhs_va.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const path = join(root, "src/data/tml_vertical_alignment.csv");
let text = readFileSync(path, "utf8");
if (text.includes("HHS_Launching_Track")) {
  console.log("HHS VA already present — skip");
  process.exit(0);
}

const rows = [
  ",HHS_Launching_Track,POB,,0.042,,,,5.521,-1.5,,,",
  ",HHS_Launching_Track,PVC,,33.166,,,,5.025,-1.5,,,",
  ",HHS_Launching_Track,PVI,,55.663,,,,4.687,,,,-1500",
  ",HHS_Launching_Track,PVT,,78.161,,,,5.025,1.5,,,",
  ",HHS_Launching_Track,PVC,,179.691,,,,6.547,1.5,,,",
  ",HHS_Launching_Track,PVI,,209.688,,,,6.997,,,,2000",
  ",HHS_Launching_Track,PVT,,239.684,,,,6.547,-1.5,,,",
  ",HHS_Launching_Track,PVC,,307.9,,,,5.524,-1.5,,,",
  ",HHS_Launching_Track,PVI,,315.998,,,,5.403,,,,-8100",
  ",HHS_Launching_Track,PVT,,324.095,,,,5.298,-1.3,,,",
  ",HHS_Launching_Track,PVC,,459.01,,,,3.544,-1.3,,,",
  ",HHS_Launching_Track,PVI,,470.058,,,,3.4,,,,-1700",
  ",HHS_Launching_Track,PVT,,481.108,,,,3.4,0,,,",
  ",HHS_Launching_Track,PVC,,906.569,,,,3.4,0,,,",
  ",HHS_Launching_Track,PVI,,917.631,,,,3.4,,,,1500",
  ",HHS_Launching_Track,PVT,,928.692,,,,3.237,-1.475,,,",
  ",HHS_Launching_Track,POE,,987.963,,,,2.363,-1.475,,,",
  ",HHS_Retreival_Track,POB,,644.062,,,,3.4,0,,,",
  ",HHS_Retreival_Track,PVC,,901.478,,,,3.4,0,,,",
  ",HHS_Retreival_Track,PVI,,912.54,,,,3.4,,,,1500",
  ",HHS_Retreival_Track,PVT,,923.6,,,,3.237,-1.475,,,",
  ",HHS_Retreival_Track,POE,,981.163,,,,2.388,-1.475,,,",
  ",HHS_Emg_Launching_Track,POB,,0,,,,2.269,2.546,,,",
  ",HHS_Emg_Launching_Track,PVC,,74.194,,,,4.158,2.546,,,",
  ",HHS_Emg_Launching_Track,PVI,,93.417,,,,4.647,,,,1000",
  ",HHS_Emg_Launching_Track,PVT,,112.645,,,,4.397,-1.3,,,",
  ",HHS_Emg_Launching_Track,POE,,139.863,,,,4.043,-1.3,,,",
  ",HHS_Cleaning_Track,POB,,0,,,,4.766,-1.3,,,",
  ",HHS_Cleaning_Track,PVC,,73.347,,,,3.812,-1.3,,,",
  ",HHS_Cleaning_Track,PVI,,85.846,,,,3.65,,,,-1923.219",
  ",HHS_Cleaning_Track,PVT,,98.347,,,,3.65,0,,,",
  ",HHS_Cleaning_Track,POE,,426.354,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_1,POB,,0,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_1,POE,,325.036,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_2,POB,,0,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_2,POE,,270.382,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_3,POB,,0,,,,4.536,-1.3,,,",
  ",HHS_Stabling_Siding_3,PVC,,55.67,,,,3.812,-1.3,,,",
  ",HHS_Stabling_Siding_3,PVI,,58.17,,,,3.65,,,,-1923.219",
  ",HHS_Stabling_Siding_3,PVT,,80.671,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_3,POE,,411.651,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_4,POB,,0,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_4,POE,,265.871,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_5,POB,,0,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_5,POE,,293.339,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_6,POB,,0,,,,5.286,-1.3,,,",
  ",HHS_Stabling_Siding_6,PVC,,113.385,,,,3.812,-1.3,,,",
  ",HHS_Stabling_Siding_6,PVI,,125.885,,,,3.65,,,,-1923.219",
  ",HHS_Stabling_Siding_6,PVT,,138.385,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_6,POE,,482.868,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_7,POB,,0,,,,4.167,-1.3,,,",
  ",HHS_Stabling_Siding_7,PVC,,27.247,,,,3.812,-1.3,,,",
  ",HHS_Stabling_Siding_7,PVI,,39.746,,,,3.65,,,,-1923.219",
  ",HHS_Stabling_Siding_7,PVT,,52.247,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_7,POE,,377.49,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_8,POB,,0,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_8,POE,,266.606,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_9,POB,,0,,,,4.91,-1.3,,,",
  ",HHS_Stabling_Siding_9,PVC,,84.416,,,,3.812,-1.3,,,",
  ",HHS_Stabling_Siding_9,PVI,,96.915,,,,3.65,,,,-1923.219",
  ",HHS_Stabling_Siding_9,PVT,,109.416,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_9,POE,,438.284,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_10,POB,,0,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_10,POE,,266.884,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_11,POB,,0,,,,3.65,0,,,",
  ",HHS_Stabling_Siding_11,POE,,335.899,,,,3.65,0,,,",
  ",HHS_Inspection_Track,POB,,0,,,,4.556,-1.3,,,",
  ",HHS_Inspection_Track,PVC,,57.193,,,,3.812,-1.3,,,",
  ",HHS_Inspection_Track,PVI,,69.692,,,,3.65,,,,-1923.219",
  ",HHS_Inspection_Track,PVT,,82.193,,,,3.65,0,,,",
  ",HHS_Inspection_Track,POE,,462.803,,,,3.65,0,,,",
];

if (!text.endsWith("\n")) text += "\n";
writeFileSync(path, text + rows.join("\n") + "\n");
console.log("appended", rows.length, "HHS VA rows");
