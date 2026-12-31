/**
 * Study overlaps:
 *   TMC_TT2 ↔ TMC_Stabling_Track_2
 *   TMC_TT1 ↔ TMC_Permanent_Way_Siding_1
 *
 * Usage: npx tsx scripts/study_tt_stabling_pway_overlaps.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import {
  buildTrackNetwork,
  nearestOnTrack,
} from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const PAIRS = [
  { a: "TMC_TT2", b: "TMC_Stabling_Track_2" },
  { a: "TMC_TT1", b: "TMC_Permanent_Way_Siding_1" },
];

const { alignments } = prepareTmlAlignments(
  readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
);
const origin = {
  easting: alignments.find((x) => x.name === "TML_Down").points[0].easting,
  northing: alignments.find((x) => x.name === "TML_Down").points[0].northing,
};

function absDh(a, b) {
  let d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  d = (Math.abs(d) * 180) / Math.PI;
  return Math.min(d, Math.abs(180 - d));
}

function model(name) {
  const aln = alignments.find((x) => x.name === name);
  if (!aln) return null;
  return buildAlignment(name, aln.points, 1, origin);
}

function classifyAlong(via, host, sepOn = 0.5, dhOn = 1.0) {
  const STEP = 1;
  let mode = null;
  const segs = [];
  const push = () => {
    if (mode) segs.push({ ...mode });
    mode = null;
  };
  for (let s = via.sMin; s <= via.sMax + 1e-9; s += STEP) {
    const ss = Math.min(s, via.sMax);
    const p = via.poseAt(ss);
    const n = nearestOnTrack(host, p.x, p.y);
    const dH = absDh(p.heading, host.poseAt(n.s).heading);
    let kind = "off";
    if (n.dist <= sepOn && dH <= dhOn) kind = "on";
    else if (n.dist <= 2 && dH <= 5) kind = "near";
    else if (n.dist <= 12 && dH <= 15) kind = "parallel";
    if (!mode || mode.kind !== kind) {
      push();
      mode = {
        kind,
        s0: ss,
        s1: ss,
        minSep: n.dist,
        maxSep: n.dist,
        maxDh: dH,
        hostS0: n.s,
        hostS1: n.s,
      };
    } else {
      mode.s1 = ss;
      mode.minSep = Math.min(mode.minSep, n.dist);
      mode.maxSep = Math.max(mode.maxSep, n.dist);
      mode.maxDh = Math.max(mode.maxDh, dH);
      mode.hostS1 = n.s;
    }
  }
  push();
  return segs;
}

function tipReport(label, via, host) {
  for (const which of ["start", "end"]) {
    const s = which === "start" ? via.sMin : via.sMax;
    const c =
      which === "start"
        ? via.controlLocal[0]
        : via.controlLocal[via.controlLocal.length - 1];
    const p = via.poseAt(s);
    const n = nearestOnTrack(host, p.x, p.y);
    const hp = host.poseAt(n.s);
    const nearC = host.controlLocal.reduce(
      (best, x) => {
        const d = hypot(x.x - p.x, x.y - p.y);
        return d < best.d ? { c: x, d } : best;
      },
      { c: null, d: Infinity },
    );
    console.log(
      `  ${label} ${which} ${c?.type}@${(c?.chainage ?? s).toFixed(2)} → ${host.name}@${n.s.toFixed(2)} sep=${n.dist.toFixed(3)} dH=${absDh(p.heading, hp.heading).toFixed(2)}°; nearest ${nearC.c?.type}@${nearC.c?.chainage.toFixed(2)} chord=${nearC.d.toFixed(3)}`,
    );
  }
}

function controlSegOnHost(via, host) {
  const ctrls = via.controlLocal;
  for (let i = 0; i < ctrls.length - 1; i++) {
    const a = ctrls[i];
    const b = ctrls[i + 1];
    const samples = [0, 0.25, 0.5, 0.75, 1].map(
      (t) => a.chainage + t * (b.chainage - a.chainage),
    );
    let allOn = true;
    let maxSep = 0;
    let maxDh = 0;
    for (const s of samples) {
      const p = via.poseAt(s);
      const n = nearestOnTrack(host, p.x, p.y);
      const dH = absDh(p.heading, host.poseAt(n.s).heading);
      maxSep = Math.max(maxSep, n.dist);
      maxDh = Math.max(maxDh, dH);
      if (!(n.dist <= 0.5 && dH <= 1)) allOn = false;
    }
    const tip =
      i === 0 ? "START" : i === ctrls.length - 2 ? "END" : "mid";
    console.log(
      `  [${i}] ${a.type}@${a.chainage.toFixed(2)}→${b.type}@${b.chainage.toFixed(2)} (${Math.abs(b.chainage - a.chainage).toFixed(1)}m) ${tip} fullyOn=${allOn} maxSep=${maxSep.toFixed(3)} maxDh=${maxDh.toFixed(2)}°`,
    );
  }
}

const net = buildTrackNetwork(alignments, 2);
const out = {};

for (const { a: nameA, b: nameB } of PAIRS) {
  const A = model(nameA);
  const B = model(nameB);
  console.log(`\n======== ${nameA} ↔ ${nameB} ========`);
  if (!A || !B) {
    console.log("  MISSING", !A ? nameA : "", !B ? nameB : "");
    continue;
  }
  console.log(
    `  ${nameA}: s=${A.sMin.toFixed(2)}..${A.sMax.toFixed(2)} len=${(A.sMax - A.sMin).toFixed(1)}`,
  );
  console.log(
    `  ${nameB}: s=${B.sMin.toFixed(2)}..${B.sMax.toFixed(2)} len=${(B.sMax - B.sMin).toFixed(1)}`,
  );
  console.log(
    `  ${nameA} ctrls:`,
    A.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "),
  );
  console.log(
    `  ${nameB} ctrls:`,
    B.controlLocal.map((c) => `${c.type}@${c.chainage.toFixed(2)}`).join(", "),
  );

  // Live trim state
  const liveA = net.tracks[nameA];
  const liveB = net.tracks[nameB];
  if (liveA) {
    console.log(
      `  live ${nameA}: ${liveA.sMin.toFixed(2)}..${liveA.sMax.toFixed(2)} (raw ${A.sMin.toFixed(2)}..${A.sMax.toFixed(2)})`,
    );
  }
  if (liveB) {
    console.log(
      `  live ${nameB}: ${liveB.sMin.toFixed(2)}..${liveB.sMax.toFixed(2)} (raw ${B.sMin.toFixed(2)}..${B.sMax.toFixed(2)})`,
    );
  }

  console.log(`\n--- along ${nameA} vs ${nameB} ---`);
  const segsAB = classifyAlong(A, B);
  for (const g of segsAB) {
    if (g.s1 - g.s0 < 0.5) continue;
    console.log(
      `  ${g.kind.padEnd(10)} ${nameA} ${g.s0.toFixed(1)}..${g.s1.toFixed(1)} (${(g.s1 - g.s0).toFixed(0)}m) sep ${g.minSep.toFixed(3)}..${g.maxSep.toFixed(3)} dH≤${g.maxDh.toFixed(2)} host≈${g.hostS0.toFixed(1)}..${g.hostS1.toFixed(1)}`,
    );
  }

  console.log(`\n--- along ${nameB} vs ${nameA} ---`);
  const segsBA = classifyAlong(B, A);
  for (const g of segsBA) {
    if (g.s1 - g.s0 < 0.5) continue;
    console.log(
      `  ${g.kind.padEnd(10)} ${nameB} ${g.s0.toFixed(1)}..${g.s1.toFixed(1)} (${(g.s1 - g.s0).toFixed(0)}m) sep ${g.minSep.toFixed(3)}..${g.maxSep.toFixed(3)} dH≤${g.maxDh.toFixed(2)} host≈${g.hostS0.toFixed(1)}..${g.hostS1.toFixed(1)}`,
    );
  }

  console.log(`\n--- tips ${nameA} → ${nameB} ---`);
  tipReport(nameA, A, B);
  console.log(`--- tips ${nameB} → ${nameA} ---`);
  tipReport(nameB, B, A);

  console.log(`\n--- ${nameA} control segs on ${nameB}? ---`);
  controlSegOnHost(A, B);
  console.log(`--- ${nameB} control segs on ${nameA}? ---`);
  controlSegOnHost(B, A);

  // Network switches between the pair
  console.log(`\n--- network joins ---`);
  for (const sw of net.switches) {
    const hit =
      (sw.trackId === nameA || sw.trackId === nameB) &&
      (sw.controlTrackId === nameA ||
        sw.controlTrackId === nameB ||
        sw.id.includes(nameA.toLowerCase()) ||
        sw.id.includes(nameB.toLowerCase().replace(/_/g, "_")));
    // broader: any transfer linking the two
  }
  for (const t of net.transfers) {
    const pair = new Set([t.fromTrack, t.toTrack]);
    if (pair.has(nameA) && pair.has(nameB)) {
      console.log(
        `  ${t.fromTrack}@${t.fromS.toFixed(2)} ↔ ${t.toTrack}@${t.toS.toFixed(2)} (${t.switchId})`,
      );
    }
  }
  for (const sw of net.switches.filter(
    (s) =>
      s.id.includes(nameA.toLowerCase().slice(0, 12)) ||
      s.id.includes(nameB.toLowerCase().slice(0, 12)) ||
      ((s.trackId === nameA || s.trackId === nameB) &&
        (s.controlTrackId === nameA || s.controlTrackId === nameB)),
  )) {
    if (
      (sw.trackId === nameA || sw.trackId === nameB) &&
      (sw.controlTrackId === nameA ||
        sw.controlTrackId === nameB ||
        true)
    ) {
      // filter to relevant
      if (
        sw.trackId === nameA ||
        sw.trackId === nameB ||
        sw.controlTrackId === nameA ||
        sw.controlTrackId === nameB
      ) {
        console.log(
          `  sw ${sw.id} host=${sw.trackId}@${sw.chainage.toFixed(2)} ${sw.controlType} ctrl=${sw.controlTrackId}`,
        );
      }
    }
  }

  // Dense leave points
  console.log(`\n--- leave / join detail ---`);
  for (const [via, host, label] of [
    [A, B, `${nameA} leaves ${nameB}`],
    [B, A, `${nameB} leaves ${nameA}`],
  ]) {
    let lastOn = null;
    for (let s = via.sMin; s <= via.sMax; s += 0.5) {
      const p = via.poseAt(s);
      const n = nearestOnTrack(host, p.x, p.y);
      const on =
        n.dist <= 0.5 && absDh(p.heading, host.poseAt(n.s).heading) <= 1;
      if (on) lastOn = { s, sep: n.dist, hostS: n.s };
      else if (lastOn && s - lastOn.s <= 1) {
        console.log(
          `  ${label}: last on @${lastOn.s.toFixed(2)} (host@${lastOn.hostS.toFixed(2)} sep=${lastOn.sep.toFixed(3)}); first off @${s.toFixed(2)}`,
        );
        lastOn = null;
        // continue to find more runs — reset
      }
    }
    // also first-on from each tip
    for (const which of ["start", "end"]) {
      const s0 = which === "start" ? via.sMin : via.sMax;
      const dir = which === "start" ? 1 : -1;
      for (let k = 0; k < 500; k++) {
        const s = s0 + dir * k * 0.5;
        if (s < via.sMin || s > via.sMax) break;
        const p = via.poseAt(s);
        const n = nearestOnTrack(host, p.x, p.y);
        const on =
          n.dist <= 0.5 && absDh(p.heading, host.poseAt(n.s).heading) <= 1;
        if (which === "start" && !on && k === 0) {
          console.log(`  ${via.name} start: OFF host at tip`);
          break;
        }
        if (which === "start" && !on) {
          console.log(
            `  ${via.name} start-on runs to @${(s - 0.5).toFixed(2)} then leaves`,
          );
          break;
        }
        if (which === "end" && !on && k === 0) {
          console.log(`  ${via.name} end: OFF host at tip`);
          break;
        }
        if (which === "end" && !on) {
          console.log(
            `  ${via.name} end-on runs back to @${(s + 0.5).toFixed(2)} then leaves inward`,
          );
          break;
        }
      }
    }
  }

  out[`${nameA}__${nameB}`] = { segsAB, segsBA };
}

mkdirSync(new URL("../.local", import.meta.url), { recursive: true });
writeFileSync(
  new URL("../.local/tt_stabling_pway_overlaps.json", import.meta.url),
  JSON.stringify(out, null, 2),
);
console.log("\nwrote .local/tt_stabling_pway_overlaps.json");
