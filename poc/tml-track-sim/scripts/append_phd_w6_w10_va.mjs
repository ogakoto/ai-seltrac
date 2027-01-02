/**
 * Append PHD_W6..W10 VA (idempotent). PVI-only → PVC/PVT via L=|R|A/100.
 * Run: npx tsx scripts/append_phd_w6_w10_va.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const path = join(root, "src/data/tml_vertical_alignment.csv");
let text = readFileSync(path, "utf8");
if (/^,PHD_W8,/m.test(text) && /^,PHD_W10,/m.test(text)) {
  console.log("PHD_W6..W10 VA already present — skip");
  process.exit(0);
}

function rowsFor(name, pvi, R, z, g1, g2, pob, poe) {
  const A = Math.abs(g2 - g1);
  const L = Math.abs(R) * A / 100;
  const h = L / 2;
  const pvc = pvi - h;
  const pvt = pvi + h;
  const zpvc = z - (g1 / 100) * h;
  const zpvt = z + (g2 / 100) * h;
  const zpob = zpvc - (g1 / 100) * (pvc - pob);
  const r = (n, d = 3) => Number(n.toFixed(d));
  // Keep HA tip chainages exact (toFixed can push ~0.3 mm outside span).
  const rc = (n) => {
    const s = String(n);
    return s.includes(".") ? Number(n) : n;
  };
  return [
    `,${name},POB,,${pob},,,,${r(zpob)},${g1},,,`,
    `,${name},PVC,,${rc(Number(pvc.toFixed(4)))},,,,${r(zpvc)},${g1},,,`,
    `,${name},PVI,,${pvi},,,,${r(z)},,,,${R}`,
    `,${name},PVT,,${rc(Number(pvt.toFixed(4)))},,,,${r(zpvt)},${g2},,,`,
    `,${name},POE,,${poe},,,,${r(zpvt)},${g2},,,`,
  ];
}

const rows = [
  // W10/W9: R=-4000, −0.78→0, L=31.2
  ...rowsFor("PHD_W10", 1221.941, -4000, 12.3, -0.78, 0, 1091.108, 2013.7267),
  ...rowsFor("PHD_W9", 1222.438, -4000, 12.3, -0.78, 0, 1132.7968, 1968.0319),
  // W8/W7/W6: R=-2000, −1.4→0, L=28
  ...rowsFor("PHD_W8", 1162.79, -2000, 12.3, -1.4, 0, 1040.5427, 2126.9802),
  ...rowsFor("PHD_W7", 1163.265, -2000, 12.3, -1.4, 0, 1112.4433, 1968.05),
  ...rowsFor("PHD_W6", 1164.198, -2000, 12.3, -1.4, 0, 1077.4582, 2002.0022),
];

if (!text.endsWith("\n")) text += "\n";
writeFileSync(path, text + rows.join("\n") + "\n");
console.log("appended", rows.length, "PHD_W6..W10 VA rows");
for (const line of rows.filter((r) => r.includes(",POB,") || r.includes(",PVC,") || r.includes(",PVI,"))) {
  if (line.includes(",PVI,") || line.includes(",POB,")) console.log(" ", line.slice(1, 60));
}
