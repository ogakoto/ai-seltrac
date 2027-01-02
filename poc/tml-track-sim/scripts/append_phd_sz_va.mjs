/**
 * Append PHD_SZ VA (idempotent).
 * Sheet only gave POE@2931.9335 elev 14.713 / 0.681%. Reconstruct POB at HA
 * PC@2719.3362 with same grade (back-calc elev ≈13.265 — matches W1 tip).
 * Run: npx tsx scripts/append_phd_sz_va.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const path = join(root, "src/data/tml_vertical_alignment.csv");
let text = readFileSync(path, "utf8");
if (/^,PHD_SZ,/m.test(text)) {
  console.log("PHD_SZ VA already present — skip");
  process.exit(0);
}

const s0 = 2719.3362;
const s1 = 2931.9335;
const g = 0.681;
const z1 = 14.713;
const z0 = Number((z1 - (g / 100) * (s1 - s0)).toFixed(3));

const rows = [
  `,PHD_SZ,POB,,${s0},,,,${z0},${g},,,`,
  `,PHD_SZ,POE,,${s1},,,,${z1},${g},,,`,
];

if (!text.endsWith("\n")) text += "\n";
writeFileSync(path, text + rows.join("\n") + "\n");
console.log("appended PHD_SZ VA (POB elev", z0, "from constant", g + "%)");
