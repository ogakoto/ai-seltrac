import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import {
  buildTrackNetwork,
  nearestOnTrack,
} from "../src/network/trackNetwork.ts";

function headingDeltaDeg(a, b) {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (d * 180) / Math.PI;
}

const { alignments } = normalizeNonMainlineToMainSense(
  parseAlignmentCsv(
    readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
  ),
);
const p3 = alignments.find((a) => a.name === "PHD_P3");
console.log(
  "PHD_P3 radii",
  p3.points.filter((p) => p.radius).map((p) => `${p.type}@${p.chainage.toFixed(2)} R=${p.radius}`),
);

const net = buildTrackNetwork(alignments, 2);
const via = net.tracks.PHD_P3;
const tip = via.poseAt(via.sMax);
const host = net.tracks.PHD_P1;
const n = nearestOnTrack(host, tip.x, tip.y);
const hp = host.poseAt(n.s);
console.log(
  `end vs PHD_P1: sep=${n.dist.toFixed(4)} dH=${headingDeltaDeg(tip.heading, hp.heading).toFixed(3)}°`,
);

const start = via.poseAt(via.sMin);
const p4a = net.tracks.PHD_P4A;
const ns = nearestOnTrack(p4a, start.x, start.y);
const hs = p4a.poseAt(ns.s);
console.log(
  `start vs PHD_P4A: sep=${ns.dist.toFixed(4)} dH=${headingDeltaDeg(start.heading, hs.heading).toFixed(3)}°`,
);

const wired = net.transfers.filter(
  (t) =>
    (t.fromTrack === "PHD_P3" && Math.abs(t.fromS - via.sMax) < 0.5) ||
    (t.toTrack === "PHD_P3" && Math.abs(t.toS - via.sMax) < 0.5),
);
console.log(
  "end wired?",
  wired.length
    ? wired.map((t) => `${t.fromTrack}@${t.fromS.toFixed(2)}→${t.toTrack}@${t.toS.toFixed(2)}`).join("; ")
    : "NO",
);
const sw = net.switches.filter((s) => s.id.includes("phd_p3"));
for (const s of sw) {
  console.log(`switch ${s.id} host=${s.trackId}@${s.chainage.toFixed(2)} ${s.controlType}`);
}
console.log(
  "max residual",
  Math.max(0, ...via.residuals.map((r) => r.dist)).toFixed(4),
);
