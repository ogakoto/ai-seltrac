/**
 * Find tip stubs (POB→inner / inner→POE) fully on another via — candidates to trim.
 */
import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import {
  nearestOnTrack,
  trimViaTipStubs,
  tangentSnapToTrack,
} from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const SEP = 0.5;
const DH = 1.0;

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
  buildAlignment(n, alignments.find((a) => a.name === n).points, 2, origin),
);

function dH(a, b) {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (Math.abs(d) * 180) / Math.PI;
}

function onHost(branch, s, host) {
  const bp = branch.poseAt(s);
  let hint = s;
  if (hint < host.sMin - 50 || hint > host.sMax + 50) {
    hint = nearestOnTrack(host, bp.x, bp.y).s;
  }
  const lo = Math.max(host.sMin, hint - 100);
  const hi = Math.min(host.sMax, hint + 100);
  let best = { s: hint, dist: Infinity };
  for (let u = lo; u <= hi; u += 1) {
    const p = host.poseAt(u);
    const d = hypot(p.x - bp.x, p.y - bp.y);
    if (d < best.dist) best = { s: u, dist: d };
  }
  for (let u = best.s - 1; u <= best.s + 1; u += 0.1) {
    if (u < host.sMin || u > host.sMax) continue;
    const p = host.poseAt(u);
    const d = hypot(p.x - bp.x, p.y - bp.y);
    if (d < best.dist) best = { s: u, dist: d };
  }
  const hp = host.poseAt(best.s);
  const h = Math.min(
    dH(bp.heading, hp.heading),
    dH(bp.heading, hp.heading + Math.PI),
  );
  return { on: best.dist <= SEP && h <= DH, sep: best.dist, dH: h, hostS: best.s };
}

function segmentOnHost(branch, s0, s1, host) {
  const lo = Math.min(s0, s1);
  const hi = Math.max(s0, s1);
  if (hi - lo < 0.15) return onHost(branch, lo, host).on;
  const samples = [lo, lo + 0.25 * (hi - lo), 0.5 * (lo + hi), lo + 0.75 * (hi - lo), hi];
  return samples.every((s) => onHost(branch, s, host).on);
}

const vias = alignments.filter((a) => a.name !== "TML_Up" && a.name !== "TML_Down");
const models = {};
for (const a of vias) {
  const raw = buildAlignment(a.name, a.points, 1, origin);
  models[a.name] = trimViaTipStubs(raw, mains).model; // after main-stub trim
}

console.log("## Tip stubs fully on another via (after main-trim)\n");
const findings = [];
for (const name of Object.keys(models)) {
  const branch = models[name];
  const ctrls = branch.controlLocal;
  if (ctrls.length < 2) continue;

  for (const which of ["start", "end"]) {
    const tip = which === "start" ? ctrls[0] : ctrls[ctrls.length - 1];
    const inner = which === "start" ? ctrls[1] : ctrls[ctrls.length - 2];
    if (which === "start" && tip.type !== "POB") continue;
    if (which === "end" && tip.type !== "POE") continue;
    const len = Math.abs(tip.chainage - inner.chainage);
    if (len < 0.2) continue;

    for (const hostName of Object.keys(models)) {
      if (hostName === name) continue;
      const host = models[hostName];
      if (!segmentOnHost(branch, tip.chainage, inner.chainage, host)) continue;
      const tipHit = onHost(branch, tip.chainage, host);
      findings.push({
        via: name,
        tip: which,
        pair: `${tip.type}→${inner.type}`,
        ch0: tip.chainage,
        ch1: inner.chainage,
        len,
        host: hostName,
        hostS: tipHit.hostS,
        sep: tipHit.sep,
        dH: tipHit.dH,
      });
    }
  }
}

findings.sort((a, b) => b.len - a.len || a.via.localeCompare(b.via));
for (const f of findings) {
  console.log(
    `${f.via} ${f.tip} [${f.pair}] ${f.ch0.toFixed(2)}→${f.ch1.toFixed(2)} ` +
      `(${f.len.toFixed(1)}m) FULLY on ${f.host}@~${f.hostS.toFixed(1)} ` +
      `sep=${f.sep.toFixed(3)} dH=${f.dH.toFixed(2)}`,
  );
}
console.log(`\n# ${findings.length} stub(s)`);

// Detail EMG ↔ LOOP
console.log("\n## TWW_EMG_SIDING vs TWW_LOOP_TRACK detail");
const emg = models.TWW_EMG_SIDING;
const loop = models.TWW_LOOP_TRACK;
if (emg && loop) {
  const pt = emg.controlLocal.find((c) => c.type === "PT" && Math.abs(c.chainage - 577.66) < 1);
  const poe = emg.controlLocal[emg.controlLocal.length - 1];
  console.log("EMG ctrls", emg.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "));
  console.log("LOOP ctrls", loop.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "));
  for (let s = 577; s <= 641; s += 5) {
    const h = onHost(emg, s, loop);
    console.log(
      `  EMG@${s.toFixed(1)} onLoop=${h.on} sep=${h.sep.toFixed(3)} dH=${h.dH.toFixed(2)} loop@${h.hostS.toFixed(2)}`,
    );
  }
  if (pt && poe) {
    console.log(
      `PT→POE fully on LOOP? ${segmentOnHost(emg, pt.chainage, poe.chainage, loop)}`,
    );
  }
  // After hypothetical trim to last PT before POE
  const lastPt = [...emg.controlLocal].reverse().find((c) => c.type === "PT" || c.type === "ST" || c.type === "CS");
  if (lastPt) {
    const tip = emg.poseAt(lastPt.chainage);
    const sn = tangentSnapToTrack(loop, tip, 150);
    console.log(
      `If trim EMG to ${lastPt.type}@${lastPt.chainage.toFixed(2)}: sep=${sn.dist.toFixed(3)} dH=${sn.dH.toFixed(2)} loop@${sn.s.toFixed(2)}`,
    );
  }
}
