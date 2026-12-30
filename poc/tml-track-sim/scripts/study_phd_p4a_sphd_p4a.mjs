/**
 * Validate whether SPHD_P4A can be combined with PHD_P4A (same stitch rule as
 * COMB_PHD_*). Usage: npx tsx scripts/study_phd_p4a_sphd_p4a.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import { stitchNewOverOld } from "../src/data/combineSphdPhd.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import {
  buildTrackNetwork,
  nearestOnTrack,
} from "../src/network/trackNetwork.ts";

const { alignments } = normalizeNonMainlineToMainSense(
  parseAlignmentCsv(
    readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
  ),
);
const origin = {
  easting: alignments.find((a) => a.name === "TML_Down").points[0].easting,
  northing: alignments.find((a) => a.name === "TML_Down").points[0].northing,
};

const rawOld = alignments.find((a) => a.name === "PHD_P4A");
const rawNeu = alignments.find((a) => a.name === "SPHD_P4A");
if (!rawOld || !rawNeu) throw new Error("missing PHD_P4A / SPHD_P4A");

const old = buildAlignment("PHD_P4A", rawOld.points, 1, origin);
const neu = buildAlignment("SPHD_P4A", rawNeu.points, 1, origin);

function absDh(a, b) {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  const deg = (Math.abs(d) * 180) / Math.PI;
  return Math.min(deg, Math.abs(180 - deg));
}

function tipReport(label, model, s, other) {
  const p = model.poseAt(s);
  const n = nearestOnTrack(other, p.x, p.y);
  const hp = other.poseAt(n.s);
  console.log(
    `${label}: on ${other.name} sep=${n.dist.toFixed(4)}m dH=${absDh(p.heading, hp.heading).toFixed(3)}° hostS=${n.s.toFixed(2)}`,
  );
  return { sep: n.dist, dH: absDh(p.heading, hp.heading), hostS: n.s };
}

console.log("=== extents ===");
console.log(
  `PHD_P4A  s=${old.sMin.toFixed(2)}..${old.sMax.toFixed(2)}  len=${(old.sMax - old.sMin).toFixed(2)}`,
);
console.log(
  `SPHD_P4A s=${neu.sMin.toFixed(2)}..${neu.sMax.toFixed(2)}  len=${(neu.sMax - neu.sMin).toFixed(2)}`,
);
console.log(
  "PHD_P4A ctrls:",
  old.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "),
);
console.log(
  "SPHD_P4A ctrls:",
  neu.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "),
);
console.log(
  "PHD_P4A sheet:",
  rawOld.points
    .map((p) => `${p.type}@${p.chainage.toFixed(2)}${p.radius != null ? ` R=${p.radius}` : ""}`)
    .join(" | "),
);
console.log(
  "SPHD_P4A sheet:",
  rawNeu.points
    .map((p) => `${p.type}@${p.chainage.toFixed(2)}${p.radius != null ? ` R=${p.radius}` : ""}`)
    .join(" | "),
);

console.log("\n=== tip vs other ===");
tipReport("SPHD start", neu, neu.sMin, old);
tipReport("SPHD end", neu, neu.sMax, old);
tipReport("PHD start", old, old.sMin, neu);
tipReport("PHD end", old, old.sMax, neu);

console.log("\n=== SPHD_P4A along vs PHD_P4A ===");
let maxSep = 0;
let sumSep = 0;
let nSamp = 0;
let maxDh = 0;
for (let s = neu.sMin; s <= neu.sMax + 1e-9; s += 1) {
  const ss = Math.min(s, neu.sMax);
  const p = neu.poseAt(ss);
  const near = nearestOnTrack(old, p.x, p.y);
  const hp = old.poseAt(near.s);
  const dH = absDh(p.heading, hp.heading);
  maxSep = Math.max(maxSep, near.dist);
  maxDh = Math.max(maxDh, dH);
  sumSep += near.dist;
  nSamp++;
}
console.log(
  `samples=${nSamp} meanSep=${(sumSep / nSamp).toFixed(4)} maxSep=${maxSep.toFixed(4)} maxDh=${maxDh.toFixed(3)}`,
);

const STEP = 1;
const SEP_ON = 0.75;
let mode = null;
const segs = [];
function pushSeg(endS) {
  if (!mode) return;
  mode.s1 = endS;
  segs.push({ ...mode });
  mode = null;
}
for (let s = old.sMin; s <= old.sMax + 1e-9; s += STEP) {
  const ss = Math.min(s, old.sMax);
  const p = old.poseAt(ss);
  const near = nearestOnTrack(neu, p.x, p.y);
  const hp = neu.poseAt(near.s);
  const dH = absDh(p.heading, hp.heading);
  let kind = "exclusive";
  if (near.dist <= SEP_ON && dH <= 5) kind = "on_SPHD";
  else if (near.dist <= 2) kind = "near";
  else if (near.dist <= 12 && dH <= 15) kind = "realigned";
  if (!mode || mode.kind !== kind) {
    if (mode) pushSeg(ss);
    mode = { kind, s0: ss, s1: ss, maxSep: near.dist, minSep: near.dist };
  } else {
    mode.s1 = ss;
    mode.maxSep = Math.max(mode.maxSep, near.dist);
    mode.minSep = Math.min(mode.minSep, near.dist);
  }
}
pushSeg(old.sMax);

console.log("\n=== PHD_P4A zones vs SPHD_P4A ===");
for (const g of segs) {
  console.log(
    `  ${g.kind.padEnd(10)} ${g.s0.toFixed(1)}..${g.s1.toFixed(1)}  len=${(g.s1 - g.s0).toFixed(1)}  sep ${g.minSep.toFixed(3)}..${g.maxSep.toFixed(3)}`,
  );
}

const onLen = segs
  .filter((g) => g.kind === "on_SPHD")
  .reduce((a, g) => a + (g.s1 - g.s0), 0);
const exclLen = segs
  .filter((g) => g.kind === "exclusive")
  .reduce((a, g) => a + (g.s1 - g.s0), 0);
const realignLen = segs
  .filter((g) => g.kind === "realigned")
  .reduce((a, g) => a + (g.s1 - g.s0), 0);
console.log(
  `zone totals: on_SPHD=${onLen.toFixed(1)}m exclusive=${exclLen.toFixed(1)}m realigned=${realignLen.toFixed(1)}m`,
);

const combined = stitchNewOverOld(rawNeu, rawOld, "COMB_PHD_P4A");
const comb = buildAlignment(combined.name, combined.points, 1, origin);
console.log("\n=== trial stitch COMB_PHD_P4A ===");
console.log(
  `geomPts=${combined.points.length} sheetPts=${combined.sheetPoints.length}`,
);
console.log(
  `s=${comb.sMin.toFixed(2)}..${comb.sMax.toFixed(2)} len=${(comb.sMax - comb.sMin).toFixed(2)}`,
);
console.log(
  "ctrls:",
  comb.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "),
);
console.log(
  "geom:",
  combined.points
    .map((p) => `${p.type}@${p.chainage.toFixed(2)}${p.radius != null ? ` R=${p.radius}` : ""}`)
    .join(" | "),
);
const hot = [...comb.residuals].sort((a, b) => b.errorM - a.errorM).slice(0, 10);
console.log(
  "residuals:",
  hot.map((r) => `${r.type}@${r.chainage.toFixed(2)} ${r.errorM.toFixed(4)}m`).join("; ") ||
    "(none)",
);
const maxR = Math.max(0, ...comb.residuals.map((r) => r.errorM));
console.log(`maxResidual=${maxR.toFixed(4)}m`);

let maxVsPhd = 0;
let maxVsPhdAt = null;
for (let s = comb.sMin; s <= comb.sMax; s += 1) {
  const p = comb.poseAt(Math.min(s, comb.sMax));
  const near = nearestOnTrack(old, p.x, p.y);
  if (near.dist > maxVsPhd) {
    maxVsPhd = near.dist;
    maxVsPhdAt = Math.min(s, comb.sMax);
  }
}
console.log(`max sep COMB vs full PHD_P4A: ${maxVsPhd.toFixed(4)}m @ ${maxVsPhdAt?.toFixed(2)}`);

// Compare: omit SPHD only (keep PHD) vs stitch
const keepPhdOnly = buildAlignment("PHD_P4A", rawOld.points, 1, origin);
let maxCombVsKeep = 0;
for (let s = comb.sMin; s <= comb.sMax; s += 1) {
  const p = comb.poseAt(Math.min(s, comb.sMax));
  const near = nearestOnTrack(keepPhdOnly, p.x, p.y);
  maxCombVsKeep = Math.max(maxCombVsKeep, near.dist);
}
console.log(
  `max sep COMB vs keep-PHD-only path: ${maxCombVsKeep.toFixed(4)}m (≈0 ⇒ SPHD adds no new geometry)`,
);

const net = buildTrackNetwork(alignments, 2);
console.log("\n=== current network roles ===");
for (const id of ["SPHD_P4A", "PHD_P4A"]) {
  const track = net.tracks[id];
  const sw = net.switches.filter(
    (s) => s.trackId === id || s.controlTrackId === id,
  );
  const tr = net.transfers.filter(
    (t) => t.fromTrack === id || t.toTrack === id,
  );
  console.log(
    `${id}: inNetwork=${!!track} len=${track ? (track.sMax - track.sMin).toFixed(1) : "—"}`,
  );
  console.log(
    "  switches:",
    sw.map((s) => `${s.id} host=${s.trackId}@${s.chainage.toFixed(1)} ctrl=${s.controlTrackId}:${s.controlType}`).join(" | ") ||
      "(none)",
  );
  console.log(
    "  transfers:",
    tr
      .map(
        (t) =>
          `${t.fromTrack}@${t.fromS.toFixed(1)}→${t.toTrack}@${t.toS.toFixed(1)}`,
      )
      .join(" ; ") || "(none)",
  );
}

// Neighbours tip-joined to either
const neighbours = new Set();
for (const t of net.transfers) {
  if (t.fromTrack === "SPHD_P4A" || t.fromTrack === "PHD_P4A") {
    neighbours.add(t.toTrack);
  }
  if (t.toTrack === "SPHD_P4A" || t.toTrack === "PHD_P4A") {
    neighbours.add(t.fromTrack);
  }
}
console.log("neighbours:", [...neighbours].sort().join(", "));

const verdict = {
  sphdIsCoincidentStub:
    maxSep < 0.75 && maxDh < 1 && onLen > 0.9 * (neu.sMax - neu.sMin),
  hasRealignBulge: realignLen > 20,
  stitchUseful: maxCombVsKeep > 0.5,
  stitchClean: maxR < 0.05,
  recommendation: null,
};
if (verdict.sphdIsCoincidentStub && !verdict.hasRealignBulge) {
  verdict.recommendation =
    "DO_NOT_STITCH_AS_REALIGN — SPHD_P4A is a coincident start stub on PHD_P4A. Prefer omit SPHD_P4A (keep PHD_P4A) or rename; stitchNewOverOld adds no new mid-corridor geometry.";
} else if (verdict.stitchClean && verdict.stitchUseful) {
  verdict.recommendation =
    "COMBINE_OK — SPHD contributes distinct geometry; stitch residuals clean.";
} else if (verdict.stitchClean && !verdict.stitchUseful) {
  verdict.recommendation =
    "COMBINE_REDUNDANT — stitch is geometrically clean but ≈ identical to PHD_P4A; omit SPHD instead.";
} else {
  verdict.recommendation =
    "COMBINE_RISKY — inspect residuals / realign zones before adding to SPHD_PHD_REALIGN_PAIRS.";
}

console.log("\n=== verdict ===");
console.log(JSON.stringify(verdict, null, 2));

mkdirSync(new URL("../.local/", import.meta.url), { recursive: true });
writeFileSync(
  new URL("../.local/study_p4a.json", import.meta.url),
  JSON.stringify(
    {
      extents: {
        phd: { sMin: old.sMin, sMax: old.sMax },
        sphd: { sMin: neu.sMin, sMax: neu.sMax },
      },
      zones: segs,
      zoneTotals: { onLen, exclLen, realignLen },
      sphdOnPhd: { meanSep: sumSep / nSamp, maxSep, maxDh },
      stitch: {
        maxResidual: maxR,
        maxVsPhd,
        maxCombVsKeep,
        ctrl: comb.controlLocal.map((c) => ({
          type: c.type,
          chainage: c.chainage,
        })),
      },
      verdict,
    },
    null,
    2,
  ),
);
console.log("wrote .local/study_p4a.json");
