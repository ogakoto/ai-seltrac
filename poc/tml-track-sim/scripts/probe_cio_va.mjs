/** Quick CIO_POCKET_TRACK elev check. Run: npx tsx scripts/probe_cio_va.mjs */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hydrateTrackNetwork } from "../src/network/serializeNetwork.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const n = hydrateTrackNetwork(
  JSON.parse(readFileSync(join(root, ".local/tml_network.json"), "utf8")),
);
const t = n.tracks.CIO_POCKET_TRACK;
const samples = [
  t.sMin,
  -8,
  0,
  100,
  232.4,
  249.12,
  265.84,
  400,
  t.sMax,
];
console.log({
  span: [t.sMin, t.sMax],
  knots: t.elevKnots?.length,
  vaEls: t.vaElements?.length,
});
for (const s of samples) {
  if (s < t.sMin - 1e-6 || s > t.sMax + 1e-6) continue;
  const p = t.poseAt(s);
  console.log(
    `  @${s.toFixed(2)} z=${p.z.toFixed(3)} g=${p.gradePercent.toFixed(4)}% ${p.vaLabel}`,
  );
}
const xoA = n.tracks.CIO_POCKET_TRACK_XOVER_A;
const xoB = n.tracks.CIO_POCKET_TRACK_XOVER_B;
for (const [name, tr] of [
  ["XOVER_A", xoA],
  ["XOVER_B", xoB],
]) {
  if (!tr) continue;
  console.log(name, {
    knots: tr.elevKnots?.length,
    z0: tr.poseAt(tr.sMin).z.toFixed(3),
    z1: tr.poseAt(tr.sMax).z.toFixed(3),
  });
}
