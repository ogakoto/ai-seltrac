/**
 * Validate elevation continuity at joints:
 *  1) all wired transfers (tip joins / xovers)
 *  2) THROUGH_CONTINUITY_PAIRS seams
 *  3) plan-close tips (≤ tip-join snap) not already covered — excl. Up↔Down stack
 *
 * Run: npx tsx scripts/validate_join_elev.mjs
 * → console summary + .local/join_elev_mismatches.md
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hydrateTrackNetwork } from "../src/network/serializeNetwork.ts";
import {
  nearestOnTrack,
  THROUGH_CONTINUITY_PAIRS,
} from "../src/network/trackNetwork.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, ".local");
const FAIL_M = 0.02;
const WARN_M = 0.005;
const TIP_SNAP_M = 1.0;
const TIP_DH_DEG = 5;

const n = hydrateTrackNetwork(
  JSON.parse(readFileSync(join(root, ".local/tml_network.json"), "utf8")),
);

/**
 * @typedef {{
 *   kind: string;
 *   a: string; b: string; aS: number; bS: number;
 *   zA: number; zB: number; dz: number;
 *   planSep: number; switchId?: string;
 * }} JoinElev
 */

/** @type {JoinElev[]} */
const joins = [];
const seen = new Set();

function absDh(a, b) {
  let d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  d = (Math.abs(d) * 180) / Math.PI;
  return Math.min(d, Math.abs(180 - d));
}

function addJoin(j) {
  const aKey = `${j.a}@${j.aS.toFixed(2)}`;
  const bKey = `${j.b}@${j.bS.toFixed(2)}`;
  const pairKey = `${j.kind}|${[aKey, bKey].sort().join("↔")}`;
  if (seen.has(pairKey)) return;
  seen.add(pairKey);
  joins.push(j);
}

// ── 1) Wired transfers ──────────────────────────────────────────────
for (const tr of n.transfers) {
  const ta = n.tracks[tr.fromTrack];
  const tb = n.tracks[tr.toTrack];
  if (!ta || !tb) continue;
  const pa = ta.poseAt(tr.fromS);
  const pb = tb.poseAt(tr.toS);
  addJoin({
    kind: "transfer",
    a: tr.fromTrack,
    b: tr.toTrack,
    aS: tr.fromS,
    bS: tr.toS,
    zA: pa.z ?? 0,
    zB: pb.z ?? 0,
    dz: (pb.z ?? 0) - (pa.z ?? 0),
    planSep: Math.hypot(pa.x - pb.x, pa.y - pb.y),
    switchId: tr.switchId,
  });
}

// ── 2) Through-continuity seams ─────────────────────────────────────
for (const { a, b } of THROUGH_CONTINUITY_PAIRS) {
  const ta = n.tracks[a];
  const tb = n.tracks[b];
  if (!ta || !tb) continue;
  for (const [tipTrack, hostTrack] of [
    [ta, tb],
    [tb, ta],
  ]) {
    for (const which of ["start", "end"]) {
      const s = which === "start" ? tipTrack.sMin : tipTrack.sMax;
      const p = tipTrack.poseAt(s);
      const near = nearestOnTrack(hostTrack, p.x, p.y);
      if (near.dist > TIP_SNAP_M) continue;
      const hp = hostTrack.poseAt(near.s);
      if (absDh(p.heading, hp.heading) > TIP_DH_DEG) continue;
      // Prefer tip sitting on host tip or mid-body seam
      addJoin({
        kind: "through",
        a: tipTrack.name,
        b: hostTrack.name,
        aS: s,
        bS: near.s,
        zA: p.z ?? 0,
        zB: hp.z ?? 0,
        dz: (hp.z ?? 0) - (p.z ?? 0),
        planSep: near.dist,
      });
    }
  }
}

/** Tips that already have a wired transfer (covered by kind=transfer). */
function tipWired(trackId, s) {
  // Match transfer stations within 0.6 m chainage
  for (const tr of n.transfers) {
    if (tr.fromTrack === trackId && Math.abs(tr.fromS - s) < 0.6) return true;
    if (tr.toTrack === trackId && Math.abs(tr.toS - s) < 0.6) return true;
  }
  return false;
}

/** Protection trap points — not running joins (plan-close by design). */
const TRAP_TIP_TRACKS = new Set(["SPHD_E05-TP"]);

// ── 3) Unwired plan-close tips (possible missed joints) ─────────────
const MAIN = new Set(["TML_Up", "TML_Down"]);
for (const id of n.trackOrder) {
  const tipTrack = n.tracks[id];
  if (!tipTrack) continue;
  for (const which of ["start", "end"]) {
    const s = which === "start" ? tipTrack.sMin : tipTrack.sMax;
    if (tipWired(id, s)) continue; // elev already checked via transfer
    if (TRAP_TIP_TRACKS.has(id)) continue;
    const p = tipTrack.poseAt(s);
    let best = null;
    for (const hid of n.trackOrder) {
      if (hid === id) continue;
      // Intentional grade-separated stack — not a join
      if (MAIN.has(id) && MAIN.has(hid)) continue;
      const host = n.tracks[hid];
      if (!host) continue;
      const near = nearestOnTrack(host, p.x, p.y);
      if (near.dist > TIP_SNAP_M) continue;
      const hp = host.poseAt(near.s);
      const dH = absDh(p.heading, hp.heading);
      if (dH > TIP_DH_DEG) continue;
      if (!best || near.dist < best.dist) {
        best = {
          host: hid,
          s: near.s,
          dist: near.dist,
          z: hp.z ?? 0,
          dH,
        };
      }
    }
    if (!best) continue;
    addJoin({
      kind: "unwired-close",
      a: id,
      b: best.host,
      aS: s,
      bS: best.s,
      zA: p.z ?? 0,
      zB: best.z,
      dz: best.z - (p.z ?? 0),
      planSep: best.dist,
    });
  }
}

joins.sort((x, y) => Math.abs(y.dz) - Math.abs(x.dz));

const fails = joins.filter((j) => Math.abs(j.dz) > FAIL_M);
const warns = joins.filter(
  (j) => Math.abs(j.dz) > WARN_M && Math.abs(j.dz) <= FAIL_M,
);
const ok = joins.length - fails.length - warns.length;
const maxAbs = joins.reduce((m, j) => Math.max(m, Math.abs(j.dz)), 0);

const byKind = {};
for (const j of joins) {
  byKind[j.kind] = (byKind[j.kind] ?? 0) + 1;
}

mkdirSync(outDir, { recursive: true });
const lines = [];
lines.push("# Join elevation continuity");
lines.push("");
lines.push(`Generated by \`scripts/validate_join_elev.mjs\`.`);
lines.push("");
lines.push(
  `Thresholds: fail > ${FAIL_M} m, warn > ${WARN_M} m. Plan-close snap ≤ ${TIP_SNAP_M} m / ${TIP_DH_DEG}°. Up↔Down stack excluded.`,
);
lines.push("");
lines.push("## Summary");
lines.push("");
lines.push(`| | Count |`);
lines.push(`| --- | ---: |`);
lines.push(`| joins checked | ${joins.length} |`);
for (const [k, c] of Object.entries(byKind).sort()) {
  lines.push(`| · ${k} | ${c} |`);
}
lines.push(`| ok (≤ ${WARN_M} m) | ${ok} |`);
lines.push(`| warn | ${warns.length} |`);
lines.push(`| **fail** | **${fails.length}** |`);
lines.push(`| max \\|Δz\\| | ${maxAbs.toFixed(4)} m |`);
lines.push("");

function table(rows, title) {
  lines.push(`## ${title}`);
  lines.push("");
  if (!rows.length) {
    lines.push("_none_");
    lines.push("");
    return;
  }
  lines.push(
    "| Δz (m) | kind | Track A @ ch | zA | Track B @ ch | zB | plan sep (m) | switch |",
  );
  lines.push("| ---: | --- | --- | ---: | --- | ---: | ---: | --- |");
  for (const j of rows) {
    lines.push(
      `| ${j.dz >= 0 ? "+" : ""}${j.dz.toFixed(4)} | ${j.kind} | \`${j.a}\` @ ${j.aS.toFixed(2)} | ${j.zA.toFixed(3)} | \`${j.b}\` @ ${j.bS.toFixed(2)} | ${j.zB.toFixed(3)} | ${j.planSep.toFixed(3)} | ${j.switchId ?? "—"} |`,
    );
  }
  lines.push("");
}

table(fails, "Fails");
table(warns, "Warns");

// Top-N largest |dz| even if ok (for audit)
lines.push("## Largest |Δz| (all kinds, top 20)");
lines.push("");
lines.push("| Δz (m) | kind | A | B |");
lines.push("| ---: | --- | --- | --- |");
for (const j of joins.slice(0, 20)) {
  lines.push(
    `| ${j.dz >= 0 ? "+" : ""}${j.dz.toFixed(4)} | ${j.kind} | \`${j.a}\` | \`${j.b}\` |`,
  );
}
lines.push("");

writeFileSync(join(outDir, "join_elev_mismatches.md"), lines.join("\n"));

console.log("Join elev continuity (transfers + through + plan-close)");
console.log(
  `  checked=${joins.length} (${Object.entries(byKind)
    .map(([k, c]) => `${k}=${c}`)
    .join(", ")})`,
);
console.log(
  `  ok=${ok} warn=${warns.length} fail=${fails.length} max|dz|=${maxAbs.toFixed(4)} m`,
);
console.log(`  report: ${join(outDir, "join_elev_mismatches.md")}`);
if (fails.length) {
  console.log("  fails:");
  for (const j of fails.slice(0, 40)) {
    console.log(
      `    [${j.kind}] Δz=${j.dz >= 0 ? "+" : ""}${j.dz.toFixed(3)} m  ${j.a}@${j.aS.toFixed(1)} (${j.zA.toFixed(2)}) ↔ ${j.b}@${j.bS.toFixed(1)} (${j.zB.toFixed(2)})`,
    );
  }
}
if (warns.length) {
  console.log("  warns:");
  for (const j of warns.slice(0, 30)) {
    console.log(
      `    [${j.kind}] Δz=${j.dz >= 0 ? "+" : ""}${j.dz.toFixed(4)} m  ${j.a} ↔ ${j.b}`,
    );
  }
}
if (!fails.length && !warns.length) {
  console.log("  all joints within warn band");
}
