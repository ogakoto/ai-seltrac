import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { omitLegacyAlignments } from "../src/data/omitLegacyAlignments.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import { buildTrackNetwork } from "../src/network/trackNetwork.ts";

const raw = parseAlignmentCsv(
  readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
);
console.log("csv alignments", raw.length);
console.log(raw.map((a) => a.name).sort().join("\n"));

const { alignments } = normalizeNonMainlineToMainSense(omitLegacyAlignments(raw));
const net = buildTrackNetwork(alignments, 2);
const inCsv = new Set(raw.map((a) => a.name));
const inNet = new Set(net.trackOrder);
const dropped = [...inCsv].filter((n) => !inNet.has(n)).sort();
console.log("\n# in CSV but dropped from network", dropped.length);
console.log(dropped.join("\n") || "(none)");
console.log("\n# TMC/TWD in CSV");
console.log(
  raw
    .map((a) => a.name)
    .filter((n) => /TMC|TWD|New_TMC/i.test(n))
    .join("\n") || "(none)",
);
console.log("\n# network tracks", net.trackOrder.length, "switches", net.switches.length);
