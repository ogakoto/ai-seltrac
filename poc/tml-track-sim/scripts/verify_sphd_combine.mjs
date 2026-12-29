/**
 * Verify COMB_PHD_W11 / W12 / M1 stitch + network omit of sources.
 * Usage: npx tsx scripts/verify_sphd_combine.mjs
 */
import { readFileSync } from "node:fs";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import {
  OMITTED_SPHD_PHD_SOURCES,
  SPHD_PHD_REALIGN_PAIRS,
} from "../src/data/combineSphdPhd.ts";
import { buildTrackNetwork } from "../src/network/trackNetwork.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";

const csv = readFileSync(
  new URL("../src/data/tml_alignment.csv", import.meta.url),
  "utf8",
);
const { alignments, notes } = prepareTmlAlignments(csv);
for (const n of notes.filter((x) => x.includes("COMB_") || x.includes("skip"))) {
  console.log(n);
}

const names = new Set(alignments.map((a) => a.name));
console.log("\n# omitted sources present?", [...OMITTED_SPHD_PHD_SOURCES].filter((n) => names.has(n)));
console.log(
  "# combined present?",
  SPHD_PHD_REALIGN_PAIRS.map((p) => p.combined).filter((n) => names.has(n)),
);

const origin = {
  easting: alignments.find((a) => a.name === "TML_Down").points[0].easting,
  northing: alignments.find((a) => a.name === "TML_Down").points[0].northing,
};

for (const p of SPHD_PHD_REALIGN_PAIRS) {
  const a = alignments.find((x) => x.name === p.combined);
  if (!a) continue;
  const m = buildAlignment(a.name, a.points, 2, origin);
  const maxR = Math.max(0, ...m.residuals.map((r) => r.dist || 0));
  console.log(
    `\n${p.combined}: s=${m.sMin.toFixed(2)}..${m.sMax.toFixed(2)} len=${(m.sMax - m.sMin).toFixed(1)} ctrls=${m.controlLocal.length} maxResidual=${Number.isFinite(maxR) ? maxR.toFixed(3) : "n/a"}`,
  );
  console.log(
    "  ",
    m.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(1)}`).join(", "),
  );
  const hot = m.residuals.filter((r) => r.dist > 0.05);
  if (hot.length) {
    console.log(
      "  residual hot:",
      hot.map((r) => `${r.type}@${r.chainage.toFixed(1)} ${r.dist.toFixed(3)}m`).join("; "),
    );
  }
}

const net = buildTrackNetwork(alignments, 2);
console.log(
  `\n[network] tracks=${Object.keys(net.tracks).length} switches=${net.switches.length}`,
);
for (const p of SPHD_PHD_REALIGN_PAIRS) {
  const sw = net.switches.filter(
    (s) =>
      s.trackId === p.combined ||
      s.controlTrackId === p.combined ||
      s.id.includes(p.combined.toLowerCase()),
  );
  console.log(
    `  ${p.combined}: ${sw.length} switches`,
    sw.map((s) => s.id).join(", ") || "(none by name — geometric hosts may differ)",
  );
}
// Any leftover references?
for (const id of OMITTED_SPHD_PHD_SOURCES) {
  if (net.tracks[id]) console.log("ERROR still in network:", id);
}
