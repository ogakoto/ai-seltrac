/**
 * Append A16_S1 / A16_S2 VA (idempotent).
 * S1 VA from PC@0 (HA POB@−92 stub uncovered); S2 full sheet span.
 * Run: npx tsx scripts/append_a16_va.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const path = join(root, "src/data/tml_vertical_alignment.csv");
let text = readFileSync(path, "utf8");
if (/^,A16_S1,/m.test(text) && /^,A16_S2,/m.test(text)) {
  console.log("A16_S1/S2 VA already present — skip");
  process.exit(0);
}

// A16_S1 MOS-reversed (sheet POB ↔ Down). User sheet: POB elev 22.547 @ −0.503%,
// VC shifted (PVI@196.246). S2 sheet as-is.
const rows = [
  ",A16_S1,POB,,0,,,,22.547,-0.503,,,",
  ",A16_S1,PVC,,183.672,,,,21.623,-0.503,,,",
  ",A16_S1,PVI,,196.246,,,,21.56,,,,-5000",
  ",A16_S1,PVT,,208.821,,,,21.56,0,,,",
  ",A16_S1,POE,,488.8730313344,,,,21.56,0,,,",
  ",A16_S2,POB,,0,,,,22.3013,-0.5,,,",
  ",A16_S2,PVC,,118.261,,,,21.71,-0.5,,,",
  ",A16_S2,PVI,,148.26,,,,21.56,,,,-12000",
  ",A16_S2,PVT,,178.26,,,,21.56,0,,,",
  ",A16_S2,POE,,438.9671337882,,,,21.56,0,,,",
];

if (!text.endsWith("\n")) text += "\n";
writeFileSync(path, text + rows.join("\n") + "\n");
console.log("appended", rows.length, "A16_S1/S2 VA rows");
