import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import {
  buildTrackNetwork,
  nearestOnTrack,
  trimViaTipStubs,
} from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const { alignments } = normalizeNonMainlineToMainSense(
  parseAlignmentCsv(
    readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
  ),
);
const net = buildTrackNetwork(alignments, 2);
const origin = { easting: net.originEasting, northing: net.originNorthing };
const mains = [net.tracks.TML_Up, net.tracks.TML_Down];

function dH(a, b) {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (Math.abs(d) * 180) / Math.PI;
}

const hostFar = [];
for (const sw of net.switches) {
  const host = net.tracks[sw.trackId];
  let best = null;
  for (const c of host.controlLocal) {
    const d = hypot(c.x - sw.x, c.y - sw.y);
    if (!best || d < best.d) best = { type: c.type, ch: c.chainage, d };
  }
  if (best && best.d > 0.75) {
    hostFar.push({
      id: sw.id,
      host: sw.trackId,
      hostCh: sw.chainage,
      tipCtrl: `${sw.controlTrackId}:${sw.controlType}`,
      nearestHost: `${best.type}@${best.ch.toFixed(2)}`,
      dist: best.d,
    });
  }
}
hostFar.sort((a, b) => b.dist - a.dist);
console.log(`## G. Switches whose nearest MAIN sheet control is >0.75m (${hostFar.length})`);
console.log("dist_m\tid\thost@ch\ttip_ctrl\tnearest_main_ctrl");
for (const r of hostFar) {
  console.log(
    `${r.dist.toFixed(2)}\t${r.id}\t${r.host}@${r.hostCh.toFixed(2)}\t${r.tipCtrl}\t${r.nearestHost}`,
  );
}

console.log("\n## H. Partial soft tip overlap after trim (POB/POE tip, soft≥8m)");
let softN = 0;
for (const aln of alignments) {
  if (aln.name === "TML_Up" || aln.name === "TML_Down") continue;
  const raw = buildAlignment(aln.name, aln.points, 2, origin);
  const { model } = trimViaTipStubs(raw, mains);
  for (const which of ["start", "end"]) {
    const ctrls = model.controlLocal;
    if (ctrls.length < 2) continue;
    const tipC = which === "start" ? ctrls[0] : ctrls[ctrls.length - 1];
    const inner = which === "start" ? ctrls[1] : ctrls[ctrls.length - 2];
    if (!(tipC.type === "POB" || tipC.type === "POE")) continue;
    for (const host of mains) {
      let ol = 0;
      let lastOn = tipC.chainage;
      const dir = which === "start" ? 1 : -1;
      const limit = which === "start" ? model.sMax : model.sMin;
      for (
        let s = tipC.chainage;
        which === "start" ? s <= limit : s >= limit;
        s += dir * 0.5
      ) {
        const bp = model.poseAt(s);
        const n = nearestOnTrack(host, bp.x, bp.y);
        const hp = host.poseAt(n.s);
        const h = Math.min(
          dH(bp.heading, hp.heading),
          dH(bp.heading, hp.heading + Math.PI),
        );
        if (n.dist <= 0.75 && h <= 1.5) {
          ol = Math.abs(s - tipC.chainage);
          lastOn = s;
        } else break;
      }
      if (ol >= 8) {
        softN++;
        console.log(
          `${aln.name}\t${which}\t${tipC.type}@${tipC.chainage.toFixed(2)}\tinner ${inner.type}@${inner.chainage.toFixed(2)}\t${host.name}\tsoft ${ol.toFixed(1)}m\tuntil ${lastOn.toFixed(2)}`,
        );
      }
    }
  }
}
if (!softN) console.log("(none)");

// Via-to-via tip candidates (tip near another non-main tip, not on main)
console.log("\n## I. Via tips near another via tip (≤2m) but far from mains (>2m)");
const viaModels = {};
for (const aln of alignments) {
  if (aln.name === "TML_Up" || aln.name === "TML_Down") continue;
  if (!net.tracks[aln.name]) continue;
  viaModels[aln.name] = net.tracks[aln.name];
}
const names = Object.keys(viaModels);
let vv = 0;
for (const name of names) {
  const m = viaModels[name];
  for (const which of ["start", "end"]) {
    const s = which === "start" ? m.sMin : m.sMax;
    const tip = m.poseAt(s);
    const toMain = Math.min(
      nearestOnTrack(net.tracks.TML_Up, tip.x, tip.y).dist,
      nearestOnTrack(net.tracks.TML_Down, tip.x, tip.y).dist,
    );
    if (toMain <= 2) continue;
    let best = null;
    for (const other of names) {
      if (other === name) continue;
      const o = viaModels[other];
      for (const ow of ["start", "end"]) {
        const os = ow === "start" ? o.sMin : o.sMax;
        const ot = o.poseAt(os);
        const d = hypot(ot.x - tip.x, ot.y - tip.y);
        if (d <= 2 && (!best || d < best.d)) {
          best = { other, ow, d, och: os };
        }
      }
    }
    if (best) {
      vv++;
      const c = which === "start" ? m.controlLocal[0] : m.controlLocal[m.controlLocal.length - 1];
      console.log(
        `${name}:${which} ${c?.type}@${(c?.chainage ?? s).toFixed(2)}\t↔\t${best.other}:${best.ow}\tsep ${best.d.toFixed(3)}m\t(mainDist ${toMain.toFixed(2)}m)`,
      );
    }
  }
}
if (!vv) console.log("(none)");
