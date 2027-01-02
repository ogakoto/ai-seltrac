/**
 * Probe HHS VA fails. Run: npx tsx scripts/probe_hhs_va_fails.mjs
 */
import { readFileSync } from "node:fs";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import {
  alignVerticalToHorizontalSense,
  parseVerticalAlignmentCsv,
} from "../src/data/parseVerticalAlignmentCsv.ts";
import { buildTrackNetwork } from "../src/network/trackNetwork.ts";

const haText = readFileSync(
  new URL("../src/data/tml_alignment.csv", import.meta.url),
  "utf8",
);
const vaText = readFileSync(
  new URL("../src/data/tml_vertical_alignment.csv", import.meta.url),
  "utf8",
);
const prepared = prepareTmlAlignments(haText);
const { alignments: vaAll } = alignVerticalToHorizontalSense(
  parseVerticalAlignmentCsv(vaText),
  prepared.alignments,
  prepared.reversed,
);
const net = buildTrackNetwork(prepared.alignments, 2);

for (const name of ["HHS_Emg_Launching_Track", "HHS_Stabling_Siding_3"]) {
  const ha = prepared.alignments.find((a) => a.name === name);
  const va = vaAll.find((a) => a.name === name);
  const t = net.tracks[name];
  console.log("\n===", name, "===");
  console.log(
    "HA",
    ha.points.map((p) => `${p.type}@${p.chainage}`),
  );
  console.log(
    "VA",
    va.points.map(
      (p) =>
        `${p.type}@${p.chainage} z=${p.elevation} g=${p.gradePercent ?? ""} R=${p.radius ?? ""}`,
    ),
  );
  console.log("net", t.sMin, "→", t.sMax);
  const haMin = ha.points[0].chainage;
  const haMax = ha.points[ha.points.length - 1].chainage;
  for (const p of va.points) {
    const outside = p.chainage < haMin - 1e-6 || p.chainage > haMax + 1e-6;
    if (outside) {
      console.log(
        "OUTSIDE HA",
        p.type,
        p.chainage,
        "ha",
        haMin,
        "→",
        haMax,
        "Δ",
        p.chainage < haMin ? p.chainage - haMin : p.chainage - haMax,
      );
    }
  }
  if (name.includes("Siding_3")) {
    const pvc = va.points.find((p) => p.type === "PVC");
    const pvi = va.points.find((p) => p.type === "PVI");
    const pvt = va.points.find((p) => p.type === "PVT");
    const L1 = pvi.chainage - pvc.chainage;
    const L2 = pvt.chainage - pvi.chainage;
    const A = Math.abs((pvt.gradePercent ?? 0) - (pvc.gradePercent ?? 0));
    const Lexp = (Math.abs(pvi.radius) * A) / 100;
    console.log({
      L1,
      L2,
      asym: Math.abs(L1 - L2),
      L: L1 + L2,
      Lexp,
      fixPviIfSymmetric: pvc.chainage + (L1 + L2) / 2,
    });
  }
}

console.log(
  "\nreversed HHS?",
  prepared.reversed.filter((n) => n.startsWith("HHS_")),
);
