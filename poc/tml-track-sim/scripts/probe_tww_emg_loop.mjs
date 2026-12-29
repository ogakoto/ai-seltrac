import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import {
  nearestOnTrack,
  tangentSnapToTrack,
  trimViaTipStubs,
} from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const { alignments } = normalizeNonMainlineToMainSense(
  parseAlignmentCsv(
    readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
  ),
);
const dn = alignments.find((a) => a.name === "TML_Down");
const origin = {
  easting: dn.points[0].easting,
  northing: dn.points[0].northing,
};
const mains = ["TML_Up", "TML_Down"].map((n) =>
  buildAlignment(
    n,
    alignments.find((a) => a.name === n).points,
    2,
    origin,
  ),
);

const emgRaw = buildAlignment(
  "TWW_EMG_SIDING",
  alignments.find((a) => a.name === "TWW_EMG_SIDING").points,
  0.5,
  origin,
);
const loopRaw = buildAlignment(
  "TWW_LOOP_TRACK",
  alignments.find((a) => a.name === "TWW_LOOP_TRACK").points,
  0.5,
  origin,
);
const emg = trimViaTipStubs(emgRaw, mains).model;
const loop = trimViaTipStubs(loopRaw, mains).model;

console.log("EMG", emg.sMin.toFixed(2), "..", emg.sMax.toFixed(2), emg.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "));
console.log("LOOP", loop.sMin.toFixed(2), "..", loop.sMax.toFixed(2), loop.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "));

for (const which of ["start", "end"]) {
  const s = which === "start" ? emg.sMin : emg.sMax;
  const tip = emg.poseAt(s);
  const c = which === "start" ? emg.controlLocal[0] : emg.controlLocal.at(-1);
  for (const [name, host] of [
    ["TML_Up", mains[0]],
    ["TML_Down", mains[1]],
    ["TWW_LOOP_TRACK", loop],
  ]) {
    const sn = tangentSnapToTrack(host, tip, 150);
    console.log(
      `EMG ${which} ${c.type}@${c.chainage.toFixed(2)} → ${name}: sep=${sn.dist.toFixed(3)}m dH=${sn.dH.toFixed(2)}° host@${sn.s.toFixed(2)}`,
    );
  }
}

// Best EMG→LOOP along both
let best = null;
for (const which of ["start", "end"]) {
  const tipS = which === "start" ? emg.sMin : emg.sMax;
  const tip = emg.poseAt(tipS);
  for (const ow of ["start", "end"]) {
    const os = ow === "start" ? loop.sMin : loop.sMax;
    const ot = loop.poseAt(os);
    const d = hypot(tip.x - ot.x, tip.y - ot.y);
    const dH = Math.min(
      Math.abs((((tip.heading - ot.heading + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI),
      Math.abs((((tip.heading - ot.heading + 2 * Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI),
    );
    // also soft snap onto loop body
    const sn = tangentSnapToTrack(loop, tip, 200);
    console.log(
      `tip-pair EMG:${which} ↔ LOOP:${ow} tipDist=${d.toFixed(3)}m | softOnLoop sep=${sn.dist.toFixed(3)} dH=${sn.dH.toFixed(2)} @${sn.s.toFixed(2)}`,
    );
    if (!best || sn.dist < best.dist) best = { which, ow, ...sn };
  }
}
console.log("best soft", best);
