/**
 * Precompute TrackNetwork JSON for fast app boot (private builds).
 * Output: .local/tml_network.json — proprietary; do not publish publicly.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import {
  applyVerticalElevationToNetwork,
  profilesFromVerticalCsv,
} from "../src/data/applyVerticalElevation.ts";
import { applyCantToNetwork } from "../src/data/applyCant.ts";
import { buildTrackNetwork } from "../src/network/trackNetwork.ts";
import { serializeTrackNetwork } from "../src/network/serializeNetwork.ts";

const root = path.dirname(fileURLToPath(import.meta.url));
const pkg = path.resolve(root, "..");
const csvPath = path.join(pkg, "src/data/tml_alignment.csv");
const vaPath = path.join(pkg, "src/data/tml_vertical_alignment.csv");
const outDir = path.join(pkg, ".local");
const outPath = path.join(outDir, "tml_network.json");
const SAMPLE_STEP = 2;

const csv = readFileSync(csvPath, "utf8");
const vaCsv = readFileSync(vaPath, "utf8");
const log = console.info;
const warn = console.warn;
console.info = (...args) => {
  const s = String(args[0] ?? "");
  if (s.startsWith("[tml-network]") || s.startsWith("[prepare]")) log(...args);
};
console.warn = warn;

const t0 = performance.now();
const prepared = prepareTmlAlignments(csv);
let network = buildTrackNetwork(prepared.alignments, SAMPLE_STEP);
network = applyVerticalElevationToNetwork(
  network,
  profilesFromVerticalCsv(vaCsv, {
    haAlignments: prepared.alignments,
    reversedNames: prepared.reversed,
  }),
  prepared.alignments,
);
network = applyCantToNetwork(network, prepared.alignments);
const payload = serializeTrackNetwork(network, SAMPLE_STEP);
mkdirSync(outDir, { recursive: true });
writeFileSync(outPath, JSON.stringify(payload));
console.info = log;

const bytes = Buffer.byteLength(JSON.stringify(payload));
log(
  `[prebuild] wrote ${outPath} (${(bytes / 1e6).toFixed(1)} MB, ` +
    `${network.trackOrder.length} tracks, ${Math.round(performance.now() - t0)} ms)`,
);
