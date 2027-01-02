/**
 * Locate continuity seams for TT↔PWay / TT↔Stabling through-joins.
 * Usage: npx tsx scripts/probe_through_seams.mjs
 */
import { readFileSync } from "node:fs";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import { nearestOnTrack } from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const PAIRS = [
  { tt: "TMC_TT1", host: "TMC_Permanent_Way_Siding_1" },
  { tt: "TMC_TT2", host: "TMC_Stabling_Track_2" },
];

const { alignments } = prepareTmlAlignments(
  readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
);
const origin = {
  easting: alignments.find((a) => a.name === "TML_Down").points[0].easting,
  northing: alignments.find((a) => a.name === "TML_Down").points[0].northing,
};

function absDh(a, b) {
  let d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  d = (Math.abs(d) * 180) / Math.PI;
  return Math.min(d, Math.abs(180 - d));
}

function on(via, host, s) {
  const p = via.poseAt(s);
  const n = nearestOnTrack(host, p.x, p.y);
  const dH = absDh(p.heading, host.poseAt(n.s).heading);
  return { on: n.dist <= 0.5 && dH <= 1, sep: n.dist, dH, hostS: n.s };
}

for (const { tt: ttName, host: hostName } of PAIRS) {
  const tt = buildAlignment(
    ttName,
    alignments.find((a) => a.name === ttName).points,
    0.5,
    origin,
  );
  const host = buildAlignment(
    hostName,
    alignments.find((a) => a.name === hostName).points,
    0.5,
    origin,
  );
  console.log(`\n======== ${hostName} → ${ttName} ========`);

  // TT start controls vs host
  console.log("TT start controls vs host:");
  for (const c of tt.controlLocal.slice(0, 4)) {
    const n = nearestOnTrack(host, c.x, c.y);
    const hp = host.poseAt(n.s);
    const nearC = host.controlLocal.reduce(
      (b, x) => {
        const d = hypot(x.x - c.x, x.y - c.y);
        return d < b.d ? { c: x, d } : b;
      },
      { c: null, d: Infinity },
    );
    console.log(
      `  TT ${c.type}@${c.chainage.toFixed(2)} → host@${n.s.toFixed(2)} sep=${n.dist.toFixed(3)} dH=${absDh(tt.poseAt(c.chainage).heading, hp.heading).toFixed(2)}° nearest ${nearC.c.type}@${nearC.c.chainage.toFixed(2)} chord=${nearC.d.toFixed(3)}`,
    );
  }

  console.log("Host end controls vs TT:");
  for (const c of host.controlLocal.slice(-4)) {
    const n = nearestOnTrack(tt, c.x, c.y);
    const tp = tt.poseAt(n.s);
    const nearC = tt.controlLocal.reduce(
      (b, x) => {
        const d = hypot(x.x - c.x, x.y - c.y);
        return d < b.d ? { c: x, d } : b;
      },
      { c: null, d: Infinity },
    );
    console.log(
      `  host ${c.type}@${c.chainage.toFixed(2)} → TT@${n.s.toFixed(2)} sep=${n.dist.toFixed(3)} dH=${absDh(host.poseAt(c.chainage).heading, tp.heading).toFixed(2)}° nearest ${nearC.c.type}@${nearC.c.chainage.toFixed(2)} chord=${nearC.d.toFixed(3)}`,
    );
  }

  // Propose seam = first TT control that is still on host, after which next leaves?
  // Better: last host control that coincides with a TT control within 5cm
  console.log("Coincident control pairs (≤0.05m):");
  for (const hc of host.controlLocal) {
    for (const tc of tt.controlLocal) {
      const d = hypot(hc.x - tc.x, hc.y - tc.y);
      if (d > 0.05) continue;
      console.log(
        `  host ${hc.type}@${hc.chainage.toFixed(2)} ≡ TT ${tc.type}@${tc.chainage.toFixed(2)} (${d.toFixed(3)}m)`,
      );
    }
  }

  // Leave station along TT from start
  let lastOn = null;
  for (let s = tt.sMin; s <= tt.sMin + 200; s += 0.5) {
    const r = on(tt, host, s);
    if (r.on) lastOn = { s, ...r };
    else if (lastOn) {
      console.log(
        `TT leaves host after ${lastOn.s.toFixed(2)} (host@${lastOn.hostS.toFixed(2)}); first off ${s.toFixed(2)}`,
      );
      break;
    }
  }
}
