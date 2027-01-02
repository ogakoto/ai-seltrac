/**
 * Append PHD pocket/W1, KSR MX18A, TIS pocket VA (idempotent).
 * Run: npx tsx scripts/append_phd_ksr_tis_va.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const path = join(root, "src/data/tml_vertical_alignment.csv");
let text = readFileSync(path, "utf8");
if (/^,PHD_W1,/m.test(text) && /,KSR_XOVER_MX18A,/m.test(text)) {
  console.log("PHD/KSR/TIS VA already present — skip");
  process.exit(0);
}

const rows = [
  ",PHD_POCKET_TRACK,POB,,21717.1273,,,,13.5,-0.564,,,",
  ",PHD_POCKET_TRACK,PVC,,21884.7902,,,,12.555,-0.564,,,",
  ",PHD_POCKET_TRACK,PVI,,21929.9215,,,,12.3,,,,-16000",
  ",PHD_POCKET_TRACK,PVT,,21975.0535,,,,12.3,0,,,",
  ",PHD_POCKET_TRACK,PVC,,23072.7879,,,,12.3,0,,,",
  ",PHD_POCKET_TRACK,PVI,,23118.1354,,,,12.3,,,,-14100",
  ",PHD_POCKET_TRACK,PVT,,23163.4821,,,,12.592,0.643,,,",
  ",PHD_POCKET_TRACK,POE,,23389.675,,,,14.047,0.643,,,",
  ",PHD_W1,POB,,98.1657,,,,14.561,0.695,,,",
  ",PHD_W1,PVC,,473.6103,,,,17.172,0.695,,,",
  ",PHD_W1,PVI,,589.957,,,,17.981,,,,15950",
  ",PHD_W1,PVT,,706.3031,,,,17.093,-0.764,,,",
  ",PHD_W1,PVC,,1248.1277,,,,12.956,-0.764,,,",
  ",PHD_W1,PVI,,1334.019,,,,12.3,,,,-22500",
  ",PHD_W1,PVT,,1419.9128,,,,12.3,0,,,",
  ",PHD_W1,PVC,,2529.7081,,,,12.3,0,,,",
  ",PHD_W1,PVI,,2577.7181,,,,12.3,,,,-14100",
  ",PHD_W1,PVT,,2625.7269,,,,12.627,0.681,,,",
  ",PHD_W1,POE,,2824.4103,,,,13.98,0.681,,,",
  ",KSR_XOVER_MX18A,POB,,0,,,,14.127,0.681,,,",
  ",KSR_XOVER_MX18A,PVC,,52.8058,,,,14.487,0.681,,,",
  ",KSR_XOVER_MX18A,PVI,,57,,,,14.516,,,,4000",
  ",KSR_XOVER_MX18A,PVT,,61.1943,,,,14.535,0.472,,,",
  ",KSR_XOVER_MX18A,PVC,,131.5656,,,,14.867,0.472,,,",
  ",KSR_XOVER_MX18A,PVI,,135,,,,14.883,,,,-4000",
  ",KSR_XOVER_MX18A,PVT,,138.4344,,,,14.906,0.643,,,",
  ",KSR_XOVER_MX18A,POE,,193.9559,,,,15.263,0.643,,,",
  ",TIS_Pocket_Track,POB,,0,,,,24,0,,,",
  ",TIS_Pocket_Track,PVC,,53.6818,,,,24,0,,,",
  ",TIS_Pocket_Track,PVI,,63,,,,24,,,,6000",
  ",TIS_Pocket_Track,PVT,,72.3181,,,,23.971,-0.311,,,",
  ",TIS_Pocket_Track,POE,,555,,,,22.47,-0.311,,,",
];

if (!text.endsWith("\n")) text += "\n";
writeFileSync(path, text + rows.join("\n") + "\n");
console.log("appended", rows.length, "PHD/KSR/TIS VA rows");
