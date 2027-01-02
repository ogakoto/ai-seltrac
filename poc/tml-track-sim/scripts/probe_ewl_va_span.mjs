/** Probe EWL HA/VA spans + reverse. Run: npx tsx scripts/probe_ewl_va_span.mjs */
import { readFileSync } from "node:fs";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import {
  alignVerticalToHorizontalSense,
  parseVerticalAlignmentCsv,
} from "../src/data/parseVerticalAlignmentCsv.ts";
import { buildTrackNetwork } from "../src/network/trackNetwork.ts";

const prepared = prepareTmlAlignments(
  readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
);
const vaText = readFileSync(
  new URL("../src/data/tml_vertical_alignment.csv", import.meta.url),
  "utf8",
);
const { alignments: vaAll, notes } = alignVerticalToHorizontalSense(
  parseVerticalAlignmentCsv(vaText),
  prepared.alignments,
  prepared.reversed,
);
const net = buildTrackNetwork(prepared.alignments, 2);

const names = [
  "EWL_KAT_SIDING",
  "EWL_KAT_XOVER",
  "EWL_HUH_XOVER_A",
  "EWL_HUH_XOVER_B",
];
console.log(
  "reversed?",
  prepared.reversed.filter((n) => n.startsWith("EWL_")),
);
console.log("remap notes", notes.filter((n) => /EWL_/.test(n)));

for (const name of names) {
  const ha = prepared.alignments.find((a) => a.name === name);
  const va = vaAll.find((a) => a.name === name);
  const t = net.tracks[name];
  console.log("\n===", name, "===");
  console.log(
    "HA",
    ha.points[0].type + "@" + ha.points[0].chainage,
    "→",
    ha.points.at(-1).type + "@" + ha.points.at(-1).chainage,
  );
  console.log(
    "VA",
    va.points.map(
      (p) =>
        `${p.type}@${p.chainage.toFixed(3)} z=${p.elevation} g=${p.gradePercent ?? ""}`,
    ),
  );
  console.log("net", t.sMin, "→", t.sMax);
  if (va.points.length === 2) {
    const a = va.points[0];
    const b = va.points[1];
    const ds = b.chainage - a.chainage;
    const dz = b.elevation - a.elevation;
    console.log("POB→POE derived grade %", ((dz / ds) * 100).toFixed(4));
  }
}
