import { readFileSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import {
  nearestOnTrack,
  tangentSnapToTrack,
} from "../src/network/trackNetwork.ts";
import { hypot, normalizeAngle } from "../src/geometry/math.ts";

const text = readFileSync(
  new URL("../src/data/tml_alignment.csv", import.meta.url),
  "utf8",
);
const alignments = parseAlignmentCsv(text);
const byName = Object.fromEntries(alignments.map((a) => [a.name, a]));
const mains = ["TML_Up", "TML_Down"].filter((n) => byName[n]);

const origin = {
  easting: byName.TML_Down.points[0].easting,
  northing: byName.TML_Down.points[0].northing,
};

const models = {};
const residualByName = {};
for (const a of alignments) {
  const m = buildAlignment(a.name, a.points, 1, origin);
  models[a.name] = m;
  const worst = [...m.residuals].sort((x, y) => y.errorM - x.errorM)[0];
  residualByName[a.name] = worst;
}

function angDiffDeg(a, b) {
  return (Math.abs(normalizeAngle(a - b)) * 180) / Math.PI;
}

function tipPose(model, atStart) {
  const s = atStart ? model.sMin : model.sMax;
  return { ...model.poseAt(s), s, atStart };
}

/** Classify whether via reconstruction looks like the chord-tangent arc bug. */
function diagnoseVia(name) {
  const a = byName[name];
  const m = models[name];
  const worst = residualByName[name];
  const pts = a.points;
  const notes = [];

  // First element PC→PT / SC→CS without circle centre
  if (pts.length >= 2) {
    const p0 = pts[0];
    const p1 = pts[1];
    const pair = `${p0.type}→${p1.type}`;
    const noCenter = p0.circleEasting == null;
    const hasR = p0.radius != null || p1.radius != null;
    const isArcLike =
      (p0.type === "PC" && p1.type === "PT") ||
      (p0.type === "SC" && (p1.type === "CS" || p1.type === "PT" || p1.type === "CC")) ||
      (p0.type === "CC" && (p1.type === "CS" || p1.type === "PT" || p1.type === "CC"));
    if (isArcLike && hasR && noCenter) {
      notes.push(`first-seg ${pair} arc R=${p0.radius ?? p1.radius} no circle centre`);
    }
    if (p0.tangentEasting1 != null || p0.tangentEasting2 != null) {
      notes.push("has sheet tangents on tip");
    } else {
      notes.push("no sheet tangents on tip");
    }
  }

  // Tight ST/TS without tangents
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (!((a.type === "ST" && b.type === "TS") || (a.type === "TS" && b.type === "ST")))
      continue;
    const dxy = hypot(b.easting - a.easting, b.northing - a.northing);
    if (dxy < 0.05) {
      const hasT =
        a.tangentEasting1 != null ||
        b.tangentEasting1 != null ||
        a.tangentEasting2 != null ||
        b.tangentEasting2 != null;
      notes.push(
        `tight ${a.type}→${b.type} dxy=${(dxy * 1000).toFixed(1)}mm tangents=${hasT}`,
      );
    }
  }

  if (worst && worst.errorM > 0.05) {
    notes.push(`maxResidual ${worst.errorM.toFixed(3)}m at ${worst.type}@${worst.chainage.toFixed(2)}`);
  } else if (worst) {
    notes.push(`maxResidual ${worst.errorM.toFixed(4)}m (ok)`);
  }

  // Element kinds summary
  notes.push(`elements: ${m.elements.map((e) => e.label).join(" | ")}`);
  return notes;
}

const joinRows = [];
for (const [name, m] of Object.entries(models)) {
  if (mains.includes(name)) continue;
  for (const atStart of [true, false]) {
    const tip = tipPose(m, atStart);
    let best = null;
    for (const mainName of mains) {
      const snap = tangentSnapToTrack(models[mainName], tip, 120);
      if (!best || snap.dist < best.dist) {
        best = { ...snap, mainName, tip };
      }
    }
    if (!best || best.dist > 2) continue;
    const mainPose = models[best.mainName].poseAt(best.s);
    const dH = Math.min(
      angDiffDeg(tip.heading, mainPose.heading),
      angDiffDeg(tip.heading + Math.PI, mainPose.heading),
    );
    const flag =
      best.dist > 0.15 && dH > 2
        ? "GAP+NONTANGENT"
        : best.dist > 0.15
          ? "POSITION_GAP"
          : dH > 2
            ? "NON_TANGENT"
            : "OK";
    joinRows.push({
      via: name,
      tip: atStart ? "start" : "end",
      main: best.mainName,
      mainS: best.s,
      distM: best.dist,
      dHdeg: dH,
      tipH: tip.heading,
      mainH: mainPose.heading,
      flag,
    });
  }
}

const issues = joinRows
  .filter((r) => r.flag !== "OK")
  .sort((a, b) => b.dHdeg - a.dHdeg || b.distM - a.distM);

console.log(`tips≤2m: ${joinRows.length}  OK=${joinRows.filter((r) => r.flag === "OK").length}  issues=${issues.length}\n`);

const seen = new Set();
for (const r of issues) {
  console.log(
    `${r.flag.padEnd(16)} ${r.via.padEnd(34)} ${r.tip.padEnd(5)} → ${r.main} @${r.mainS.toFixed(1)}  d=${(r.distM * 1000).toFixed(1)}mm  dH=${r.dHdeg.toFixed(2)}°`,
  );
  if (!seen.has(r.via)) {
    seen.add(r.via);
    for (const n of diagnoseVia(r.via)) console.log(`    · ${n}`);
  }
}

// Specifically re-check the previously flagged set from ANALYSIS
const previous = [
  "KSR_XOVER_MX19A",
  "KSR_XOVER_MX18A",
  "AUS_POCKET_TRACK_C1",
  "AUS_POCKET_TRACK_C2",
  "HEO_XOVER_MX3",
  "TMC_TT_XOVER_2",
  "WKS_XOVER_MX4A",
  "WKS_XOVER_MX4B",
  "TAW_XOVER_MX1A",
  "TAW_XOVER_MX1B",
  "PHD_POCKET_TRACK",
  "PHD_POCKET_TRACK_MX17B",
  "PHD_POCKET_TRACK_MX17F",
  "PHD_POCKET_TRACK_MX17H",
  "KSR_XOVER_MX19B",
  "TMC_TT_XOVER_4A",
  "TMC_TT1",
  "TWW_EMG_SIDING",
  "ETS_XOVER_A",
  "ETS_XOVER_B",
];

console.log("\n=== Prior issue list — residual + tip dH after fixes ===");
for (const name of previous) {
  if (!models[name]) {
    console.log(`${name}: not in filtered CSV`);
    continue;
  }
  const worst = residualByName[name];
  const tips = joinRows.filter((r) => r.via === name);
  const tipStr = tips
    .map(
      (t) =>
        `${t.tip}:${t.flag} d=${(t.distM * 1000).toFixed(1)}mm dH=${t.dHdeg.toFixed(2)}°`,
    )
    .join(" | ");
  console.log(
    `${name.padEnd(34)} maxRes=${(worst?.errorM ?? 0).toFixed(4)}m  ${tipStr || "(no tip≤2m)"}`,
  );
  if ((worst?.errorM ?? 0) > 0.05 || tips.some((t) => t.flag !== "OK")) {
    for (const n of diagnoseVia(name)) console.log(`    · ${n}`);
  }
}
