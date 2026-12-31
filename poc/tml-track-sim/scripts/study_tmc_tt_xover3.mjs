/**
 * Study TMC_TT_XOVER_3 ↔ TMC_TT2 overlap / trim candidates.
 * Usage: npx tsx scripts/study_tmc_tt_xover3.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import {
  buildTrackNetwork,
  nearestOnTrack,
} from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const XNAME = "TMC_TT_XOVER_3";
const HOST = "TMC_TT2";

const { alignments } = prepareTmlAlignments(
  readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
);
const origin = {
  easting: alignments.find((a) => a.name === "TML_Down").points[0].easting,
  northing: alignments.find((a) => a.name === "TML_Down").points[0].northing,
};

const rawX = alignments.find((a) => a.name === XNAME);
const rawH = alignments.find((a) => a.name === HOST);
if (!rawX || !rawH) {
  console.log("missing", !rawX ? XNAME : "", !rawH ? HOST : "");
  console.log(
    "available TMC:",
    alignments
      .map((a) => a.name)
      .filter((n) => /TMC/i.test(n))
      .sort()
      .join(", "),
  );
  process.exit(1);
}

const x = buildAlignment(XNAME, rawX.points, 1, origin);
const h = buildAlignment(HOST, rawH.points, 1, origin);

function absDh(a, b) {
  let d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  d = (Math.abs(d) * 180) / Math.PI;
  return Math.min(d, Math.abs(180 - d));
}

console.log("=== extents ===");
console.log(
  `${XNAME} s=${x.sMin.toFixed(2)}..${x.sMax.toFixed(2)} len=${(x.sMax - x.sMin).toFixed(2)}`,
);
console.log(
  `${HOST}    s=${h.sMin.toFixed(2)}..${h.sMax.toFixed(2)} len=${(h.sMax - h.sMin).toFixed(2)}`,
);
console.log(
  "XOVER ctrls:",
  x.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "),
);
console.log(
  "TT2 ctrls (nearby):",
  h.controlLocal
    .filter((c) => {
      const tip = x.poseAt((x.sMin + x.sMax) / 2);
      return hypot(c.x - tip.x, c.y - tip.y) < 200;
    })
    .map((c) => `${c.type}@${c.chainage.toFixed(2)}`)
    .join(", ") || "(none within 200m of mid)",
);
console.log(
  "XOVER radii:",
  rawX.points
    .filter((p) => p.radius)
    .map((p) => `${p.type}@${p.chainage.toFixed(2)} R=${p.radius}`)
    .join(" | ") || "(none)",
);

// Classify each XOVER station vs TT2
const STEP = 1;
const SEP_ON = 0.5;
const SEP_NEAR = 2;
let mode = null;
const segs = [];
function push() {
  if (!mode) return;
  segs.push({ ...mode });
  mode = null;
}
for (let s = x.sMin; s <= x.sMax + 1e-9; s += STEP) {
  const ss = Math.min(s, x.sMax);
  const p = x.poseAt(ss);
  const n = nearestOnTrack(h, p.x, p.y);
  const hp = h.poseAt(n.s);
  const dH = absDh(p.heading, hp.heading);
  let kind = "off";
  if (n.dist <= SEP_ON && dH <= 1.0) kind = "on";
  else if (n.dist <= SEP_NEAR && dH <= 5) kind = "near";
  else if (n.dist <= 12) kind = "parallel";
  if (!mode || mode.kind !== kind) {
    if (mode) push();
    mode = {
      kind,
      s0: ss,
      s1: ss,
      maxSep: n.dist,
      minSep: n.dist,
      maxDh: dH,
      hostS0: n.s,
      hostS1: n.s,
    };
  } else {
    mode.s1 = ss;
    mode.maxSep = Math.max(mode.maxSep, n.dist);
    mode.minSep = Math.min(mode.minSep, n.dist);
    mode.maxDh = Math.max(mode.maxDh, dH);
    mode.hostS1 = n.s;
  }
}
push();

console.log(`\n=== ${XNAME} along-chain vs ${HOST} (on≤${SEP_ON}m/1°, near≤${SEP_NEAR}m) ===`);
for (const g of segs) {
  const len = g.s1 - g.s0;
  if (len < 0.5) continue;
  console.log(
    `  ${g.kind.padEnd(10)} X ${g.s0.toFixed(2)}..${g.s1.toFixed(2)} (${len.toFixed(1)}m) sep ${g.minSep.toFixed(3)}..${g.maxSep.toFixed(3)} dH≤${g.maxDh.toFixed(2)}°  host≈${g.hostS0.toFixed(1)}..${g.hostS1.toFixed(1)}`,
  );
}

// Control-segment check: which tip segments fully on host?
console.log("\n=== control segments fully on host? ===");
const ctrls = x.controlLocal;
for (let i = 0; i < ctrls.length - 1; i++) {
  const a = ctrls[i];
  const b = ctrls[i + 1];
  const samples = [0, 0.25, 0.5, 0.75, 1].map((t) => a.chainage + t * (b.chainage - a.chainage));
  let allOn = true;
  let maxSep = 0;
  let maxDh = 0;
  for (const s of samples) {
    const p = x.poseAt(s);
    const n = nearestOnTrack(h, p.x, p.y);
    const dH = absDh(p.heading, h.poseAt(n.s).heading);
    maxSep = Math.max(maxSep, n.dist);
    maxDh = Math.max(maxDh, dH);
    if (!(n.dist <= 0.5 && dH <= 1.0)) allOn = false;
  }
  const tip =
    i === 0
      ? "START"
      : i === ctrls.length - 2
        ? "END"
        : "mid";
  console.log(
    `  [${i}] ${a.type}@${a.chainage.toFixed(2)}→${b.type}@${b.chainage.toFixed(2)} (${Math.abs(b.chainage - a.chainage).toFixed(1)}m) ${tip} fullyOn=${allOn} maxSep=${maxSep.toFixed(3)} maxDh=${maxDh.toFixed(2)}°`,
  );
}

// Tips
console.log("\n=== tips ===");
for (const which of ["start", "end"]) {
  const s = which === "start" ? x.sMin : x.sMax;
  const p = x.poseAt(s);
  const n = nearestOnTrack(h, p.x, p.y);
  const hp = h.poseAt(n.s);
  const c = which === "start" ? ctrls[0] : ctrls[ctrls.length - 1];
  // nearest host control
  const nearC = h.controlLocal.reduce(
    (best, c0) => {
      const d = hypot(c0.x - p.x, c0.y - p.y);
      return d < best.d ? { c: c0, d } : best;
    },
    { c: null, d: Infinity },
  );
  console.log(
    `  ${which} ${c.type}@${c.chainage.toFixed(2)} → TT2@${n.s.toFixed(2)} sep=${n.dist.toFixed(3)} dH=${absDh(p.heading, hp.heading).toFixed(2)}°; nearest TT2 ctrl ${nearC.c.type}@${nearC.c.chainage.toFixed(2)} chord=${nearC.d.toFixed(3)}`,
  );
}

// What else does XOVER tip near?
console.log("\n=== XOVER tips vs other TMC / mains ===");
const others = alignments
  .filter((a) => a.name !== XNAME)
  .map((a) => buildAlignment(a.name, a.points, 2, origin));
for (const which of ["start", "end"]) {
  const s = which === "start" ? x.sMin : x.sMax;
  const p = x.poseAt(s);
  const hits = [];
  for (const o of others) {
    const n = nearestOnTrack(o, p.x, p.y);
    if (n.dist > 5) continue;
    const dH = absDh(p.heading, o.poseAt(n.s).heading);
    hits.push({ name: o.name, s: n.s, dist: n.dist, dH });
  }
  hits.sort((a, b) => a.dist - b.dist);
  console.log(
    `  ${which}:`,
    hits
      .slice(0, 8)
      .map((h0) => `${h0.name}@${h0.s.toFixed(1)} sep=${h0.dist.toFixed(3)} dH=${h0.dH.toFixed(1)}`)
      .join(" | ") || "(none ≤5m)",
  );
}

// Live network wiring
const net = buildTrackNetwork(alignments, 2);
console.log("\n=== live network ===");
const via = net.tracks[XNAME];
const host = net.tracks[HOST];
if (!via) console.log("XOVER not in network");
else {
  console.log(
    `trimmed? live s=${via.sMin.toFixed(2)}..${via.sMax.toFixed(2)} (raw ${x.sMin.toFixed(2)}..${x.sMax.toFixed(2)})`,
  );
  const sw = net.switches.filter(
    (s) =>
      s.id.includes("tmc_tt_xover_3") ||
      s.controlTrackId === XNAME ||
      (s.trackId === HOST && Math.abs(s.chainage - (via.sMin + via.sMax) / 2) < 200),
  );
  for (const s of net.switches.filter((s) => s.id.includes("tt_xover_3") || s.id.includes("tmc_tt_xover_3"))) {
    console.log(
      `  switch ${s.id} host=${s.trackId}@${s.chainage.toFixed(2)} ${s.controlType} on=${s.controlTrackId}`,
    );
  }
  const tr = net.transfers.filter(
    (t) => t.fromTrack === XNAME || t.toTrack === XNAME,
  );
  for (const t of tr) {
    console.log(
      `  transfer ${t.fromTrack}@${t.fromS.toFixed(2)} ↔ ${t.toTrack}@${t.toS.toFixed(2)} sw=${t.switchId}`,
    );
  }
}

// Trim simulation: if start stub POB/PC→inner fully on host
console.log("\n=== trim simulation ===");
if (ctrls.length >= 2 && (ctrls[0].type === "POB" || ctrls[0].type === "PC")) {
  const inner = ctrls[1];
  // check start segment on host
  const samples = [0, 0.5, 1].map(
    (t) => ctrls[0].chainage + t * (inner.chainage - ctrls[0].chainage),
  );
  const on = samples.every((s) => {
    const p = x.poseAt(s);
    const n = nearestOnTrack(h, p.x, p.y);
    return n.dist <= 0.5 && absDh(p.heading, h.poseAt(n.s).heading) <= 1;
  });
  console.log(
    `  start ${ctrls[0].type}→${inner.type}: fullyOnHost=${on}; if trim tip→${inner.type}@${inner.chainage.toFixed(2)} drop ${(inner.chainage - ctrls[0].chainage).toFixed(1)}m`,
  );
}
if (ctrls.length >= 2) {
  const tip = ctrls[ctrls.length - 1];
  const inner = ctrls[ctrls.length - 2];
  const samples = [0, 0.5, 1].map(
    (t) => inner.chainage + t * (tip.chainage - inner.chainage),
  );
  const on = samples.every((s) => {
    const p = x.poseAt(s);
    const n = nearestOnTrack(h, p.x, p.y);
    return n.dist <= 0.5 && absDh(p.heading, h.poseAt(n.s).heading) <= 1;
  });
  console.log(
    `  end ${inner.type}→${tip.type}: fullyOnHost=${on}; if trim tip→${inner.type}@${inner.chainage.toFixed(2)} drop ${(tip.chainage - inner.chainage).toFixed(1)}m`,
  );
}

// How much remains off-host after hypothetical both-end trim at first diverge?
console.log("\n=== diverge from host (first/last leave) ===");
let firstLeave = null;
let lastLeave = null;
let firstOn = null;
let lastOn = null;
for (let s = x.sMin; s <= x.sMax; s += 0.5) {
  const p = x.poseAt(s);
  const n = nearestOnTrack(h, p.x, p.y);
  const on = n.dist <= 0.5 && absDh(p.heading, h.poseAt(n.s).heading) <= 1;
  if (on) {
    if (firstOn == null) firstOn = s;
    lastOn = s;
  } else {
    if (firstLeave == null && firstOn != null) firstLeave = s;
    lastLeave = s;
  }
}
console.log(`  first on-host: ${firstOn?.toFixed(2)}`);
console.log(`  last on-host continuous from start ends ~ leave at: look segs`);
console.log(`  last sample on-host: ${lastOn?.toFixed(2)}`);

mkdirSync(new URL("../.local", import.meta.url), { recursive: true });
writeFileSync(
  new URL("../.local/tmc_tt_xover3_study.json", import.meta.url),
  JSON.stringify({ segs, ctrls: ctrls.map((c) => ({ type: c.type, ch: c.chainage })) }, null, 2),
);
console.log("\nwrote .local/tmc_tt_xover3_study.json");
