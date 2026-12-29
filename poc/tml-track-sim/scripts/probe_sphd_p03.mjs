import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { nearestOnTrack } from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const { alignments } = normalizeNonMainlineToMainSense(
  parseAlignmentCsv(
    readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
  ),
);
const origin = {
  easting: alignments.find((a) => a.name === "TML_Down").points[0].easting,
  northing: alignments.find((a) => a.name === "TML_Down").points[0].northing,
};
const models = Object.fromEntries(
  alignments.map((a) => [a.name, buildAlignment(a.name, a.points, 2, origin)]),
);

const name = "SPHD_P03";
const m = models[name];
console.log(name, "s", m.sMin.toFixed(3), "..", m.sMax.toFixed(3), "len", (m.sMax - m.sMin).toFixed(3));
console.log(
  "controls",
  m.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "),
);

for (const hostName of Object.keys(models).filter((n) => n !== name)) {
  const host = models[hostName];
  const tipS = m.poseAt(m.sMin);
  const tipE = m.poseAt(m.sMax);
  const nS = nearestOnTrack(host, tipS.x, tipS.y);
  const nE = nearestOnTrack(host, tipE.x, tipE.y);
  if (nS.dist > 2 && nE.dist > 2) continue;
  // sample midpoints for overlap fraction
  let on = 0;
  let tot = 0;
  for (let s = m.sMin; s <= m.sMax; s += 5) {
    tot++;
    const p = m.poseAt(s);
    const n = nearestOnTrack(host, p.x, p.y);
    if (n.dist <= 0.5) on++;
  }
  console.log(
    `host ${hostName}: tipStart sep=${nS.dist.toFixed(3)} tipEnd sep=${nE.dist.toFixed(3)} onHost~${((100 * on) / tot).toFixed(0)}%`,
  );
}
