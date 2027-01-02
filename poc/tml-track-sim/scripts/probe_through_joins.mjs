/**
 * Verify through-continuity joins (no switches) for TT↔PWay / TT↔Stabling.
 * Usage: npx tsx scripts/probe_through_joins.mjs
 */
import { readFileSync } from "node:fs";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import { buildTrackNetwork } from "../src/network/trackNetwork.ts";

const PAIRS = [
  ["TMC_TT1", "TMC_Permanent_Way_Siding_1"],
  ["TMC_TT2", "TMC_Stabling_Track_2"],
];

const { alignments } = prepareTmlAlignments(
  readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
);
const net = buildTrackNetwork(alignments, 2);

for (const [a, b] of PAIRS) {
  console.log(`\n======== ${a} ↔ ${b} ========`);
  for (const id of [a, b]) {
    const t = net.tracks[id];
    console.log(
      `  live ${id}: ${t.sMin.toFixed(2)}..${t.sMax.toFixed(2)} tipL=${t.controlLocal[0].type}@${t.controlLocal[0].chainage.toFixed(2)} tipR=${t.controlLocal.at(-1).type}@${t.controlLocal.at(-1).chainage.toFixed(2)}`,
    );
  }
  const sw = net.switches.filter(
    (s) =>
      s.trackId === a ||
      s.trackId === b ||
      s.controlTrackId === a ||
      s.controlTrackId === b,
  );
  console.log(
    "  switches involving pair:",
    sw.map((s) => s.id).join(", ") || "(none)",
  );
  const tr = net.transfers.filter((t) => {
    const ids = new Set([t.fromTrack, t.toTrack]);
    return ids.has(a) && ids.has(b);
  });
  for (const t of tr) {
    console.log(
      `  xfer ${t.id}: ${t.fromTrack}@${t.fromS.toFixed(2)} d${t.fromDir} → ${t.toTrack}@${t.toS.toFixed(2)} d${t.toDir}` +
        `${t.unconditional ? " UNCOND" : ""}${t.switchId ? ` sw=${t.switchId}/${t.when}` : ""}`,
    );
  }
}
