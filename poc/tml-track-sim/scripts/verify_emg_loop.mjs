import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import { buildTrackNetwork } from "../src/network/trackNetwork.ts";

const { alignments } = normalizeNonMainlineToMainSense(
  parseAlignmentCsv(
    readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
  ),
);
const net = buildTrackNetwork(alignments, 2);

const emg = net.tracks.TWW_EMG_SIDING;
console.log(
  "EMG span",
  emg ? `${emg.sMin.toFixed(2)}..${emg.sMax.toFixed(2)}` : "MISSING",
  emg?.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "),
);

const sw = net.switches.find((s) => s.id === "tww_emg_siding_end");
console.log(
  "EMG end switch:",
  sw
    ? `${sw.trackId}@${sw.chainage.toFixed(2)} ${sw.controlTrackId}:${sw.controlType}`
    : "MISSING",
);

for (const t of net.transfers.filter((x) => x.id.includes("tww_emg_siding"))) {
  console.log(
    " xfer",
    t.id,
    `${t.fromTrack}@${t.fromS.toFixed(2)} → ${t.toTrack}@${t.toS.toFixed(2)}`,
  );
}

// Confirm no POE left and no residual stub on loop
if (emg) {
  const last = emg.controlLocal[emg.controlLocal.length - 1];
  console.log("EMG tip control", last.type, last.chainage.toFixed(2));
  console.log("has POE?", emg.controlLocal.some((c) => c.type === "POE"));
}
