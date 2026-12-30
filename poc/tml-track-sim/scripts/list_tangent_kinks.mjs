/**
 * Inventory places where two tangent lines meet at an angle:
 *   A) Same alignment — PI / unlabeled straight–straight kink
 *   B) Cross-track — tip of one track sits on another with heading gap
 *
 * Usage: npx tsx scripts/list_tangent_kinks.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import {
  buildTrackNetwork,
  snapTipToHost,
} from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const DEFLECT_MIN_DEG = 0.5;
const CROSS_DH_MIN_DEG = 0.5;
const CROSS_SEP_MAX_M = 5.0;

function headingDeltaDeg(a, b) {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (Math.abs(d) * 180) / Math.PI;
}

function signedDeflectDeg(inH, outH) {
  const d =
    ((((outH - inH + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (d * 180) / Math.PI;
}

function tipMeta(viaModel, which) {
  const s = which === "start" ? viaModel.sMin : viaModel.sMax;
  const pose = viaModel.poseAt(s);
  const ctrls = viaModel.controlLocal;
  const c = which === "start" ? ctrls[0] : ctrls[ctrls.length - 1];
  return {
    which,
    type: c?.type ?? (which === "start" ? "POB" : "POE"),
    ch: c?.chainage ?? s,
    x: c?.x ?? pose.x,
    y: c?.y ?? pose.y,
    heading: pose.heading,
  };
}

function tipWired(network, viaId, which) {
  const via = network.tracks[viaId];
  if (!via) return false;
  const tipS = which === "start" ? via.sMin : via.sMax;
  return network.transfers.some(
    (t) =>
      (t.fromTrack === viaId && Math.abs(t.fromS - tipS) < 0.5) ||
      (t.toTrack === viaId && Math.abs(t.toS - tipS) < 0.5),
  );
}

const root = dirname(fileURLToPath(import.meta.url));
const csvPath = join(root, "../src/data/tml_alignment.csv");
const outDir = join(root, "../.local");
mkdirSync(outDir, { recursive: true });

const text = readFileSync(csvPath, "utf8");
const prepared = prepareTmlAlignments(text);
const alignments = prepared.alignments;
const network = buildTrackNetwork(alignments, 2);

const origin = {
  easting: alignments.find((a) => a.name === "TML_Up")?.points[0]?.easting,
  northing: alignments.find((a) => a.name === "TML_Up")?.points[0]?.northing,
};

/** A) Same-alignment tangent kinks */
const sameAlign = [];
for (const aln of alignments) {
  if (aln.points.length < 3) continue;
  const model = buildAlignment(aln.name, aln.points, 2, origin);
  const els = model.elements;
  for (let i = 0; i < els.length - 1; i++) {
    const a = els[i];
    const b = els[i + 1];
    if (a.kind !== "straight" || b.kind !== "straight") continue;
    const absDeg = headingDeltaDeg(a.start.heading, b.start.heading);
    if (absDeg < DEFLECT_MIN_DEG) continue;
    const ctrl = model.controlLocal.find(
      (c) => Math.abs(c.chainage - a.s1) < 1e-4,
    );
    sameAlign.push({
      scope: "same-alignment",
      alignment: aln.name,
      chainage: a.s1,
      controlType: ctrl?.type ?? "?",
      inSeg: a.label,
      outSeg: b.label,
      deflectDeg: signedDeflectDeg(a.start.heading, b.start.heading),
      absDeflectDeg: absDeg,
      sheetPi: ctrl?.type === "PI",
    });
  }
}
sameAlign.sort(
  (x, y) =>
    x.alignment.localeCompare(y.alignment) || x.chainage - y.chainage,
);

/** B) Cross-track tip ↔ host angled joins */
const allIds = network.trackOrder.filter((id) => network.tracks[id]);
const crossSeen = new Set();
const cross = [];

function pushCross(row) {
  // Canonical undirected key so A→B and B→A aren't double-listed for same tip
  const key = `${row.via}|${row.tip}|${row.host}`;
  if (crossSeen.has(key)) return;
  crossSeen.add(key);
  cross.push(row);
}

// Wired switches: tip heading vs host heading
for (const sw of network.switches) {
  const related = network.transfers.filter((t) => t.switchId === sw.id);
  for (const tr of related) {
    const host = network.tracks[sw.trackId];
    if (!host) continue;
    for (const viaId of [tr.fromTrack, tr.toTrack]) {
      if (viaId === sw.trackId) continue;
      const via = network.tracks[viaId];
      if (!via) continue;
      const viaS = tr.toTrack === viaId ? tr.toS : tr.fromS;
      const which =
        Math.abs(viaS - via.sMin) <= Math.abs(viaS - via.sMax)
          ? "start"
          : "end";
      const tip = tipMeta(via, which);
      const hostPose = host.poseAt(sw.chainage);
      const sep = hypot(tip.x - hostPose.x, tip.y - hostPose.y);
      const dH = Math.min(
        headingDeltaDeg(tip.heading, hostPose.heading),
        headingDeltaDeg(tip.heading, hostPose.heading + Math.PI),
      );
      if (dH < CROSS_DH_MIN_DEG) continue;
      pushCross({
        scope: "cross-track",
        kind: "wired-angled",
        via: via.name,
        tip: which,
        tipCtrl: `${tip.type}@${tip.ch.toFixed(2)}`,
        host: sw.trackId,
        hostCh: sw.chainage,
        sepM: sep,
        dHdeg: dH,
        switchId: sw.id,
        hostOnControl: true,
      });
    }
  }
}

// Unwired tips near a host with angled heading
for (const viaId of allIds) {
  const via = network.tracks[viaId];
  if (!via) continue;
  for (const which of ["start", "end"]) {
    if (tipWired(network, viaId, which)) continue;
    const tip = tipMeta(via, which);
    let best = null;
    for (const hostId of allIds) {
      if (hostId === viaId) continue;
      const join = snapTipToHost(network.tracks[hostId], {
        x: tip.x,
        y: tip.y,
        heading: tip.heading,
        chainage: tip.ch,
        viaControlType: tip.type,
        viaId,
      });
      if (!best || join.dist < best.dist) best = { hostId, ...join };
    }
    if (!best || best.dist > CROSS_SEP_MAX_M) continue;
    if (best.dH < CROSS_DH_MIN_DEG) continue;
    pushCross({
      scope: "cross-track",
      kind: "near-angled",
      via: viaId,
      tip: which,
      tipCtrl: `${tip.type}@${tip.ch.toFixed(2)}`,
      host: best.hostId,
      hostCh: best.s,
      sepM: best.dist,
      dHdeg: best.dH,
      switchId: null,
      hostOnControl: best.onControl,
    });
  }
}

cross.sort(
  (a, b) =>
    b.dHdeg - a.dHdeg ||
    a.sepM - b.sepM ||
    a.via.localeCompare(b.via) ||
    a.tip.localeCompare(b.tip),
);

const md = [
  `# Angled tangent joins (deflection / tip dH ≥ ${CROSS_DH_MIN_DEG}°)`,
  ``,
  `Two tangent lines meet at an angle:`,
  `- **A. Same alignment** — PI / unlabeled straight–straight kink`,
  `- **B. Cross-track** — tip of one track on another, headings not through-tangent`,
  ``,
  `| Metric | Value |`,
  `| --- | ---: |`,
  `| Network tracks | ${allIds.length} |`,
  `| A. Same-alignment kinks | ${sameAlign.length} |`,
  `| B. Cross-track angled | ${cross.length} |`,
  `|   wired | ${cross.filter((r) => r.kind === "wired-angled").length} |`,
  `|   near unwired | ${cross.filter((r) => r.kind === "near-angled").length} |`,
  ``,
  `## A. Same alignment (PI / tangent kink)`,
  ``,
  `| alignment | ch | ctrl | in | out | deflect ° | abs ° | sheet PI |`,
  `| --- | ---: | --- | --- | --- | ---: | ---: | --- |`,
  ...(sameAlign.length
    ? sameAlign.map(
        (r) =>
          `| \`${r.alignment}\` | ${r.chainage.toFixed(2)} | \`${r.controlType}\` | ${r.inSeg} | ${r.outSeg} | ${r.deflectDeg.toFixed(2)} | ${r.absDeflectDeg.toFixed(2)} | ${r.sheetPi ? "yes" : ""} |`,
      )
    : ["|(none)| | | | | | | |"]),
  ``,
  `## B. Cross-track — tip tangent vs host tangent`,
  ``,
  `| via | tip | tip ctrl | host | host ch | sep m | dH ° | kind | on ctrl |`,
  `| --- | --- | --- | --- | ---: | ---: | ---: | --- | --- |`,
  ...(cross.length
    ? cross.map(
        (r) =>
          `| \`${r.via}\` | ${r.tip} | ${r.tipCtrl} | \`${r.host}\` | ${r.hostCh.toFixed(2)} | ${r.sepM.toFixed(3)} | ${r.dHdeg.toFixed(2)} | ${r.kind} | ${r.hostOnControl ? "yes" : ""} |`,
      )
    : ["|(none)| | | | | | | | |"]),
  ``,
];

const mdPath = join(outDir, "angled_tangent_joins.md");
const jsonPath = join(outDir, "angled_tangent_joins.json");
writeFileSync(mdPath, md.join("\n"), "utf8");
writeFileSync(
  jsonPath,
  JSON.stringify({ sameAlign, cross }, null, 2),
  "utf8",
);

console.log(md.join("\n"));
console.log(`# wrote ${mdPath}`);
console.log(`# wrote ${jsonPath}`);
