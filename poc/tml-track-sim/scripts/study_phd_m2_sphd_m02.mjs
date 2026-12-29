/**
 * Study PHD_M2 ↔ SPHD_M02: coincidence, realign bulge, exclusive tails, wiring.
 * Usage: npx tsx scripts/study_phd_m2_sphd_m02.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import {
  buildTrackNetwork,
  nearestOnTrack,
} from "../src/network/trackNetwork.ts";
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

const rawM2 = alignments.find((a) => a.name === "PHD_M2");
const rawS = alignments.find((a) => a.name === "SPHD_M02");
const m2 = buildAlignment("PHD_M2", rawM2.points, 1, origin);
const sm = buildAlignment("SPHD_M02", rawS.points, 1, origin);

function headingDeltaDeg(a, b) {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (d * 180) / Math.PI;
}

function absDh(a, b) {
  const d = Math.abs(headingDeltaDeg(a, b));
  return Math.min(d, Math.abs(180 - d));
}

console.log("=== extents ===");
console.log(
  `PHD_M2   s=${m2.sMin.toFixed(2)}..${m2.sMax.toFixed(2)}  len=${(m2.sMax - m2.sMin).toFixed(2)}`,
);
console.log(
  `SPHD_M02 s=${sm.sMin.toFixed(2)}..${sm.sMax.toFixed(2)}  len=${(sm.sMax - sm.sMin).toFixed(2)}`,
);
console.log(
  "PHD_M2 controls:",
  m2.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "),
);
console.log(
  "SPHD_M02 controls:",
  sm.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "),
);
console.log(
  "PHD_M2 radii:",
  rawM2.points
    .filter((p) => p.radius)
    .map((p) => `${p.type}@${p.chainage.toFixed(2)} R=${p.radius}`)
    .join(" | "),
);
console.log(
  "SPHD_M02 radii:",
  rawS.points
    .filter((p) => p.radius)
    .map((p) => `${p.type}@${p.chainage.toFixed(2)} R=${p.radius}`)
    .join(" | "),
);

// Classify each M2 station: on SPHD / near / far
const STEP = 2;
const SEP_ON = 0.75;
const SEP_NEAR = 2.0;
let mode = null;
const segments = [];
function pushSeg(endS) {
  if (!mode) return;
  mode.s1 = endS;
  segments.push({ ...mode });
  mode = null;
}

const samples = [];
for (let s = m2.sMin; s <= m2.sMax + 1e-9; s += STEP) {
  const ss = Math.min(s, m2.sMax);
  const p = m2.poseAt(ss);
  const n = nearestOnTrack(sm, p.x, p.y);
  const hp = sm.poseAt(n.s);
  const dH = absDh(p.heading, hp.heading);
  const dx = p.x - hp.x;
  const dy = p.y - hp.y;
  const lat = -dx * Math.sin(hp.heading) + dy * Math.cos(hp.heading);
  const along = dx * Math.cos(hp.heading) + dy * Math.sin(hp.heading);
  let kind = "exclusive"; // M2 only
  if (n.dist <= SEP_ON && dH <= 5) kind = "coincident";
  else if (n.dist <= SEP_NEAR) kind = "near";
  else if (n.dist <= 12 && dH <= 15) kind = "realigned"; // the ~8m bulge
  samples.push({
    s: ss,
    kind,
    sep: n.dist,
    dH,
    lat,
    along,
    smS: n.s,
  });
  if (!mode || mode.kind !== kind) {
    if (mode) pushSeg(ss);
    mode = { kind, s0: ss, s1: ss, maxSep: n.dist, minSep: n.dist };
  } else {
    mode.s1 = ss;
    mode.maxSep = Math.max(mode.maxSep, n.dist);
    mode.minSep = Math.min(mode.minSep, n.dist);
  }
}
pushSeg(m2.sMax);

console.log("\n=== PHD_M2 along-chain vs SPHD_M02 ===");
for (const seg of segments) {
  const len = seg.s1 - seg.s0;
  if (len < 1) continue;
  console.log(
    `  ${seg.kind.padEnd(12)} M2 ${seg.s0.toFixed(1)}..${seg.s1.toFixed(1)}  (${len.toFixed(0)}m)  sep ${seg.minSep.toFixed(2)}..${seg.maxSep.toFixed(2)}`,
  );
}

// Reverse: SPHD stations not on M2
mode = null;
const smSegs = [];
function pushSm(endS) {
  if (!mode) return;
  mode.s1 = endS;
  smSegs.push({ ...mode });
  mode = null;
}
for (let s = sm.sMin; s <= sm.sMax + 1e-9; s += STEP) {
  const ss = Math.min(s, sm.sMax);
  const p = sm.poseAt(ss);
  const n = nearestOnTrack(m2, p.x, p.y);
  const hp = m2.poseAt(n.s);
  const dH = absDh(p.heading, hp.heading);
  let kind = "exclusive";
  if (n.dist <= SEP_ON && dH <= 5) kind = "coincident";
  else if (n.dist <= SEP_NEAR) kind = "near";
  else if (n.dist <= 12 && dH <= 15) kind = "realigned";
  if (!mode || mode.kind !== kind) {
    if (mode) pushSm(ss);
    mode = { kind, s0: ss, s1: ss, maxSep: n.dist, minSep: n.dist };
  } else {
    mode.s1 = ss;
    mode.maxSep = Math.max(mode.maxSep, n.dist);
    mode.minSep = Math.min(mode.minSep, n.dist);
  }
}
pushSm(sm.sMax);

console.log("\n=== SPHD_M02 along-chain vs PHD_M2 ===");
for (const seg of smSegs) {
  const len = seg.s1 - seg.s0;
  if (len < 1) continue;
  console.log(
    `  ${seg.kind.padEnd(12)} SM ${seg.s0.toFixed(1)}..${seg.s1.toFixed(1)}  (${len.toFixed(0)}m)  sep ${seg.minSep.toFixed(2)}..${seg.maxSep.toFixed(2)}`,
  );
}

// Dense sample through bulge
console.log("\n=== realign bulge detail (M2 → nearest SPHD) ===");
const bulge = segments.find((s) => s.kind === "realigned");
if (bulge) {
  for (let s = bulge.s0; s <= bulge.s1; s += 10) {
    const p = m2.poseAt(s);
    const n = nearestOnTrack(sm, p.x, p.y);
    const hp = sm.poseAt(n.s);
    const dx = p.x - hp.x;
    const dy = p.y - hp.y;
    const lat = -dx * Math.sin(hp.heading) + dy * Math.cos(hp.heading);
    console.log(
      `  M2@${s.toFixed(0)} → SM@${n.s.toFixed(0)} sep=${n.dist.toFixed(2)} cross=${lat.toFixed(2)} dH=${absDh(p.heading, hp.heading).toFixed(2)}°`,
    );
  }
}

// Tip poses
console.log("\n=== tips ===");
for (const [label, model] of [
  ["PHD_M2 start", m2],
  ["PHD_M2 end", m2],
  ["SPHD_M02 start", sm],
  ["SPHD_M02 end", sm],
]) {
  const which = label.includes("start") ? "start" : "end";
  const s = which === "start" ? model.sMin : model.sMax;
  const other = model === m2 ? sm : m2;
  const p = model.poseAt(s);
  const n = nearestOnTrack(other, p.x, p.y);
  const c =
    which === "start"
      ? model.controlLocal[0]
      : model.controlLocal[model.controlLocal.length - 1];
  console.log(
    `  ${label}: ${c.type}@${c.chainage.toFixed(2)}  vs other sep=${n.dist.toFixed(3)} at ${other.name}@${n.s.toFixed(2)}`,
  );
}

// Sheet control XY match between roads (same chainage band)
console.log("\n=== control proximity (each M2 ctrl → SPHD) ===");
for (const c of m2.controlLocal) {
  const n = nearestOnTrack(sm, c.x, c.y);
  const nearSm = sm.controlLocal.reduce(
    (b, x) => {
      const d = hypot(x.x - c.x, x.y - c.y);
      return d < b.d ? { x, d } : b;
    },
    { x: null, d: Infinity },
  );
  console.log(
    `  M2 ${c.type}@${c.chainage.toFixed(2)} → SM geom@${n.s.toFixed(2)} sep=${n.dist.toFixed(3)}; nearest SM ctrl ${nearSm.x?.type}@${nearSm.x?.chainage.toFixed(2)} chord=${nearSm.d.toFixed(3)}`,
  );
}

// Network: what wires to each
const net = buildTrackNetwork(alignments, 2);
console.log("\n=== network switches involving PHD_M2 / SPHD_M02 ===");
for (const sw of net.switches) {
  const hit =
    sw.trackId === "PHD_M2" ||
    sw.trackId === "SPHD_M02" ||
    sw.controlTrackId === "PHD_M2" ||
    sw.controlTrackId === "SPHD_M02" ||
    sw.id.includes("phd_m2") ||
    sw.id.includes("sphd_m02");
  if (!hit) continue;
  const tr = net.transfers.filter((t) => t.switchId === sw.id);
  const other = tr
    .map((t) =>
      t.fromTrack === sw.trackId
        ? `${t.toTrack}@${t.toS.toFixed(1)}`
        : `${t.fromTrack}@${t.fromS.toFixed(1)}`,
    )
    .join(", ");
  console.log(
    `  ${sw.id}  host=${sw.trackId}@${sw.chainage.toFixed(2)} ${sw.controlType ?? ""}  ↔ ${other}`,
  );
}

// Tracks that tip-join only one of the two
function tipJoins(trackId) {
  const t = net.tracks[trackId];
  const out = [];
  for (const tr of net.transfers) {
    if (tr.fromTrack === trackId || tr.toTrack === trackId) {
      const other = tr.fromTrack === trackId ? tr.toTrack : tr.fromTrack;
      const sOn = tr.fromTrack === trackId ? tr.fromS : tr.toS;
      out.push({ other, sOn, switchId: tr.switchId });
    }
  }
  // unique by other+s
  const seen = new Set();
  return out.filter((r) => {
    const k = `${r.other}@${r.sOn.toFixed(0)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

console.log("\n=== unique neighbors ===");
const nM2 = tipJoins("PHD_M2");
const nSm = tipJoins("SPHD_M02");
const onlyM2 = nM2.filter((r) => !nSm.some((x) => x.other === r.other));
const onlySm = nSm.filter((r) => !nM2.some((x) => x.other === r.other));
const both = nM2.filter((r) => nSm.some((x) => x.other === r.other));
console.log("  shared neighbors:", [...new Set(both.map((r) => r.other))].join(", ") || "(none)");
console.log("  only via PHD_M2:", onlyM2.map((r) => `${r.other} (at M2@${r.sOn.toFixed(0)})`).join("; ") || "(none)");
console.log("  only via SPHD_M02:", onlySm.map((r) => `${r.other} (at SM@${r.sOn.toFixed(0)})`).join("; ") || "(none)");

// Length summary
const coincidentLen = segments
  .filter((s) => s.kind === "coincident")
  .reduce((a, s) => a + (s.s1 - s.s0), 0);
const realignLen = segments
  .filter((s) => s.kind === "realigned")
  .reduce((a, s) => a + (s.s1 - s.s0), 0);
const exclLen = segments
  .filter((s) => s.kind === "exclusive")
  .reduce((a, s) => a + (s.s1 - s.s0), 0);

console.log("\n=== summary lengths on PHD_M2 ===");
console.log(`  coincident with SPHD_M02: ${coincidentLen.toFixed(0)} m`);
console.log(`  realigned (~8m offset):   ${realignLen.toFixed(0)} m`);
console.log(`  PHD_M2 exclusive tail:    ${exclLen.toFixed(0)} m`);
console.log(
  `  SPHD covers ~${(((coincidentLen + realignLen) / (m2.sMax - m2.sMin)) * 100).toFixed(0)}% of M2 chainage span (coinc+realign); exclusive tail is ${(100 * exclLen / (m2.sMax - m2.sMin)).toFixed(0)}%`,
);

mkdirSync(new URL("../.local", import.meta.url), { recursive: true });
writeFileSync(
  new URL("../.local/phd_m2_sphd_m02_study.json", import.meta.url),
  JSON.stringify({ segments, smSegs, coincidentLen, realignLen, exclLen }, null, 2),
);
console.log("\nwrote .local/phd_m2_sphd_m02_study.json");
