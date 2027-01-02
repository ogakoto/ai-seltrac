/**
 * Append SPHD_W11 / SPHD_W12 / SPHD_M02 VA (idempotent).
 * Live tracks are COMB_PHD_* — aliasSphdVerticalToCombined renames + clips.
 * SPHD_M02 sheet grades are 100× small (−0.0142 vs −1.42 family) and the
 * third-PVC sign is wrong (+0.0078); store corrected −1.417/−1.436/−0.780
 * to match W11/W12 elev limbs.
 * Run: npx tsx scripts/append_sphd_w11_w12_m02_va.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const path = join(root, "src/data/tml_vertical_alignment.csv");
let text = readFileSync(path, "utf8");
if (
  /^,SPHD_W11,/m.test(text) &&
  /^,SPHD_W12,/m.test(text) &&
  /^,SPHD_M02,/m.test(text)
) {
  console.log("SPHD_W11/W12/M02 VA already present — skip");
  process.exit(0);
}

const rows = [
  ",SPHD_W11,POB,,978.076,,,,14.856,-1.417,,,",
  ",SPHD_W11,PVC,,1014.865,,,,14.334,-1.417,,,",
  ",SPHD_W11,PVI,,1015.254,,,,14.329,,,,4000",
  ",SPHD_W11,PVT,,1015.642,,,,14.323,-1.436,,,",
  ",SPHD_W11,PVC,,1070.076,,,,13.541,-1.436,,,",
  ",SPHD_W11,PVI,,1079.92,,,,13.4,,,,-3000",
  ",SPHD_W11,PVT,,1089.765,,,,13.323,-0.78,,,",
  ",SPHD_W11,PVC,,1205.347,,,,12.422,-0.78,,,",
  ",SPHD_W11,PVI,,1220.946,,,,12.3,,,,-4000",
  ",SPHD_W11,PVT,,1236.546,,,,12.3,0,,,",
  ",SPHD_W11,POE,,1250,,,,12.3,0,,,",
  ",SPHD_W12,POB,,976.768,,,,14.856,-1.417,,,",
  ",SPHD_W12,PVC,,1013.558,,,,14.334,-1.417,,,",
  ",SPHD_W12,PVI,,1013.946,,,,14.329,,,,4000",
  ",SPHD_W12,PVT,,1014.335,,,,14.323,-1.436,,,",
  ",SPHD_W12,PVC,,1068.769,,,,13.541,-1.436,,,",
  ",SPHD_W12,PVI,,1078.613,,,,13.4,,,,-3000",
  ",SPHD_W12,PVT,,1088.458,,,,13.323,-0.78,,,",
  ",SPHD_W12,PVC,,1204.039,,,,12.422,-0.78,,,",
  ",SPHD_W12,PVI,,1219.638,,,,12.3,,,,-4000",
  ",SPHD_W12,PVT,,1235.238,,,,12.3,0,,,",
  ",SPHD_W12,POE,,1250,,,,12.3,0,,,",
  // M02 grades corrected ×100 + third-PVC sign (sheet −0.0142 / +0.0078)
  ",SPHD_M02,POB,,974.822,,,,14.856,-1.417,,,",
  ",SPHD_M02,PVC,,1011.611,,,,14.334,-1.417,,,",
  ",SPHD_M02,PVI,,1012,,,,14.329,,,,4000",
  ",SPHD_M02,PVT,,1012.389,,,,14.323,-1.436,,,",
  ",SPHD_M02,PVC,W,1065.48,,,,13.541,-1.436,,,",
  ",SPHD_M02,PVI,W,1075.32,,,,13.4,,,,-3000",
  ",SPHD_M02,PVT,W,1085.17,,,,13.323,-0.78,,,",
  ",SPHD_M02,PVC,W,1200.75,,,,12.422,-0.78,,,",
  ",SPHD_M02,PVI,W,1216.35,,,,12.3,,,,-4000",
  ",SPHD_M02,PVT,W,1231.95,,,,12.3,0,,,",
  ",SPHD_M02,POE,W1,1774.8,,,,12.3,0,,,",
];

if (!text.endsWith("\n")) text += "\n";
writeFileSync(path, text + rows.join("\n") + "\n");
console.log("appended", rows.length, "SPHD_W11/W12/M02 VA rows (M02 grades fixed)");
