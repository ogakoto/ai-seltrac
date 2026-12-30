import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { parseVerticalAlignmentCsv } from "../src/data/parseVerticalAlignmentCsv.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ha = parseAlignmentCsv(
  readFileSync(join(root, "src/data/tml_alignment.csv"), "utf8"),
).find((a) => a.name === "TML_Down");
const va = parseVerticalAlignmentCsv(
  readFileSync(join(root, "src/data/tml_vertical_alignment.csv"), "utf8"),
).find((a) => a.name === "TML_Down");

function eqn(a) {
  return a.sheetPoints
    .filter((p) => p.type === "EQNBK" || p.type === "EQNAHD")
    .map((p) => ({
      type: p.type,
      prefix: p.chainagePrefix ?? "",
      raw: p.rawChainage,
    }));
}

const he = eqn(ha);
const ve = eqn(va);
console.log("EQN events HA", he.length, "VA", ve.length);
for (let i = 0; i < Math.max(he.length, ve.length); i++) {
  const h = he[i];
  const v = ve[i];
  const mism =
    !h ||
    !v ||
    h.type !== v.type ||
    h.prefix !== v.prefix ||
    Math.abs((h.raw ?? 0) - (v.raw ?? 0)) > 0.01;
  if (mism || i >= he.length - 4) {
    console.log(
      String(i).padStart(2),
      "HA",
      h ? `${h.type} ${h.prefix} ${h.raw}` : "—",
      "| VA",
      v ? `${v.type} ${v.prefix} ${v.raw}` : "—",
      mism ? "<-- mismatch" : "",
    );
  }
}

// Also show raw CSV lines around last Down EQN in HA
const haText = readFileSync(join(root, "src/data/tml_alignment.csv"), "utf8");
const lines = haText.split(/\r?\n/);
console.log("\nHA CSV lines mentioning EQN near end of TML_Down:");
let inDown = false;
for (let li = 0; li < lines.length; li++) {
  const cols = lines[li].split(",");
  if (cols[1] === "TML_Down") inDown = true;
  else if (inDown && cols[1] && cols[1] !== "TML_Down") break;
  if (!inDown) continue;
  if (cols[2] === "EQNBK" || cols[2] === "EQNAHD") {
    if (li > lines.length - 200 || /U11|D11|D10|U10/.test(lines[li])) {
      console.log(li + 1, lines[li].slice(0, 120));
    }
  }
}
