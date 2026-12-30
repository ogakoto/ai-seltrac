/**
 * Inventory Tai Wai Depot plain TMC_* tip joins that are not through-tangent,
 * plus near tips that sit close in plan but at an angle (candidates to walk later).
 * New_TMC_* and TMC_*_TMC### stubs are omitted from the network — not in this list.
 *
 * Usage: npx tsx scripts/list_tmc_nontangent.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import {
  buildTrackNetwork,
  snapTipToHost,
} from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const DH_WIRED_FLAG = 0.5; // deg — flag wired joins above this
const DH_NEAR_FLAG = 2.0; // deg — near but angled
const SEP_NEAR_M = 5.0;

function isTmc(name) {
  return /^(TMC_|TWD_)/i.test(name);
}

function headingDeltaDeg(a, b) {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (Math.abs(d) * 180) / Math.PI;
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

const prepared = prepareTmlAlignments(
  readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
);
const network = buildTrackNetwork(prepared.alignments, 2);

const tmcIds = network.trackOrder.filter(isTmc).sort((a, b) => a.localeCompare(b));
const allIds = network.trackOrder.filter((id) => network.tracks[id]);

const wiredAngled = [];
const nearAngled = [];
const unwiredFar = [];

// A) Wired switches involving a TMC track — measure tip vs host heading
for (const sw of network.transfers) {
  // Each transfer is directed; evaluate once per switch tip using enter-to-via pattern
}
for (const sw of network.switches) {
  const involvesTmc = isTmc(sw.trackId) || isTmc(sw.controlTrackId ?? "");
  // Find via tip transfer for this switch
  const related = network.transfers.filter((t) => t.switchId === sw.id);
  if (!related.length) continue;

  // Prefer transfer that leaves host onto via (or vice versa)
  for (const tr of related) {
    const viaId =
      tr.toTrack !== sw.trackId && network.tracks[tr.toTrack]
        ? tr.toTrack
        : tr.fromTrack !== sw.trackId
          ? tr.fromTrack
          : null;
    if (!viaId || !network.tracks[viaId]) continue;
    if (!isTmc(viaId) && !isTmc(sw.trackId) && !involvesTmc) continue;
    if (!isTmc(viaId) && !isTmc(sw.trackId)) continue;

    const via = network.tracks[viaId];
    const host = network.tracks[sw.trackId];
    if (!via || !host) continue;
    const tipWhich =
      Math.abs(tr.toS - via.sMin) <= Math.abs(tr.toS - via.sMax) &&
      tr.toTrack === viaId
        ? "start"
        : Math.abs(tr.fromS - via.sMin) <= Math.abs(tr.fromS - via.sMax) &&
            tr.fromTrack === viaId
          ? "start"
          : Math.abs(
                (tr.toTrack === viaId ? tr.toS : tr.fromS) - via.sMin,
              ) <=
              Math.abs((tr.toTrack === viaId ? tr.toS : tr.fromS) - via.sMax)
            ? "start"
            : "end";
    // Recompute tip which from via tip S on this transfer
    const viaS = tr.toTrack === viaId ? tr.toS : tr.fromS;
    const which =
      Math.abs(viaS - via.sMin) <= Math.abs(viaS - via.sMax) ? "start" : "end";
    const tip = tipMeta(via, which);
    const hostPose = host.poseAt(sw.chainage);
    const sep = hypot(tip.x - hostPose.x, tip.y - hostPose.y);
    const dH = Math.min(
      headingDeltaDeg(tip.heading, hostPose.heading),
      headingDeltaDeg(tip.heading, hostPose.heading + Math.PI),
    );
    if (dH > DH_WIRED_FLAG || sep > 0.05) {
      const key = `${via.name}|${which}|${sw.id}`;
      if (wiredAngled.some((r) => r.key === key)) continue;
      wiredAngled.push({
        key,
        kind: dH > DH_WIRED_FLAG ? "wired-angled" : "wired-offset",
        via: via.name,
        tip: which,
        tipCtrl: `${tip.type}@${tip.ch.toFixed(2)}`,
        host: sw.trackId,
        hostCh: sw.chainage,
        switchId: sw.id,
        sepM: sep,
        dHdeg: dH,
      });
    }
  }
}

// B) Unwired TMC tips near some network track
for (const viaId of tmcIds) {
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
    if (!best) continue;
    if (best.dist > SEP_NEAR_M) {
      unwiredFar.push({
        via: viaId,
        tip: which,
        tipCtrl: `${tip.type}@${tip.ch.toFixed(2)}`,
        nearestHost: best.hostId,
        sepM: best.dist,
        dHdeg: best.dH,
      });
      continue;
    }
    if (best.dH > DH_NEAR_FLAG || best.dist > 1.0) {
      nearAngled.push({
        kind:
          best.dH > DH_NEAR_FLAG && best.dist <= 1.0
            ? "near-angled"
            : best.dH > DH_NEAR_FLAG
              ? "near-angled-offset"
              : "near-offset",
        via: viaId,
        tip: which,
        tipCtrl: `${tip.type}@${tip.ch.toFixed(2)}`,
        host: best.hostId,
        hostCh: best.s,
        sepM: best.dist,
        dHdeg: best.dH,
        onControl: best.onControl,
      });
    }
  }
}

wiredAngled.sort((a, b) => b.dHdeg - a.dHdeg || b.sepM - a.sepM);
nearAngled.sort((a, b) => b.dHdeg - a.dHdeg || a.sepM - b.sepM);
unwiredFar.sort((a, b) => a.via.localeCompare(b.via));

const summary = {
  networkTracks: network.trackOrder.length,
  networkSwitches: network.switches.length,
  tmcTracksInNetwork: tmcIds.length,
  tmcTrackIds: tmcIds,
  wiredAngledOrOffset: wiredAngled.length,
  nearAngledOrOffset: nearAngled.length,
  unwiredFarTips: unwiredFar.length,
};

function printSection(title, rows, cols) {
  console.log(`\n## ${title} (${rows.length})`);
  if (!rows.length) {
    console.log("(none)");
    return;
  }
  console.log(cols.join("\t"));
  for (const r of rows) {
    console.log(
      cols
        .map((c) => {
          const v = r[c];
          if (typeof v === "number") {
            if (c === "sepM") return v.toFixed(3);
            if (c === "dHdeg") return v.toFixed(2);
            if (c === "hostCh") return v.toFixed(2);
            return String(v);
          }
          return v == null ? "—" : String(v);
        })
        .join("\t"),
    );
  }
}

console.log("# summary", JSON.stringify(summary));
printSection(
  "A. Wired TMC joins — angled (dH>0.5°) and/or offset (sep>0.05m)",
  wiredAngled,
  ["kind", "via", "tip", "tipCtrl", "host", "hostCh", "sepM", "dHdeg", "switchId"],
);
printSection(
  "B. Unwired TMC tips near a track (≤5m) — angled and/or offset",
  nearAngled,
  ["kind", "via", "tip", "tipCtrl", "host", "hostCh", "sepM", "dHdeg", "onControl"],
);
printSection(
  "C. Unwired TMC tips with nearest host >5m (free / far)",
  unwiredFar,
  ["via", "tip", "tipCtrl", "nearestHost", "sepM", "dHdeg"],
);

const outDir = fileURLToPath(new URL("../.local/", import.meta.url));
mkdirSync(outDir, { recursive: true });
const payload = {
  summary,
  thresholds: {
    wiredDhDeg: DH_WIRED_FLAG,
    nearDhDeg: DH_NEAR_FLAG,
    nearSepM: SEP_NEAR_M,
  },
  wiredAngled,
  nearAngled,
  unwiredFar,
};
writeFileSync(`${outDir}tmc_nontangent_joins.json`, JSON.stringify(payload, null, 2));

const md = [];
md.push("# Tai Wai Depot (TMC) — non-tangent / angled join follow-ups");
md.push("");
md.push(
  `Generated from live network after loading plain TMC_* (New_TMC_* + TMC_*_TMC### omitted).`,
);
md.push("");
md.push(`| Metric | Value |`);
md.push(`| --- | ---: |`);
md.push(`| Network tracks | ${summary.networkTracks} |`);
md.push(`| Network switches | ${summary.networkSwitches} |`);
md.push(`| TMC tracks in network | ${summary.tmcTracksInNetwork} |`);
md.push(`| Wired angled/offset | ${summary.wiredAngledOrOffset} |`);
md.push(`| Near angled/offset (unwired) | ${summary.nearAngledOrOffset} |`);
md.push(`| Far unwired tips | ${summary.unwiredFarTips} |`);
md.push("");
md.push("Thresholds: wired flag dH>0.5° or sep>0.05 m; near flag sep≤5 m and (dH>2° or sep>1 m).");
md.push("");
md.push("Walk this list later — do not auto-fix radius hands without sheet review.");
md.push("");

md.push("## A. Wired — angled or offset");
md.push("");
if (!wiredAngled.length) md.push("(none)");
else {
  md.push("| via | tip | tip ctrl | host | host ch | sep m | dH ° | switch | kind |");
  md.push("| --- | --- | --- | --- | ---: | ---: | ---: | --- | --- |");
  for (const r of wiredAngled) {
    md.push(
      `| \`${r.via}\` | ${r.tip} | ${r.tipCtrl} | \`${r.host}\` | ${r.hostCh.toFixed(2)} | ${r.sepM.toFixed(3)} | ${r.dHdeg.toFixed(2)} | \`${r.switchId}\` | ${r.kind} |`,
    );
  }
}
md.push("");
md.push("## B. Unwired near tips — angled / offset (candidates)");
md.push("");
if (!nearAngled.length) md.push("(none)");
else {
  md.push("| via | tip | tip ctrl | nearest host | host ch | sep m | dH ° | kind |");
  md.push("| --- | --- | --- | --- | ---: | ---: | ---: | --- |");
  for (const r of nearAngled) {
    md.push(
      `| \`${r.via}\` | ${r.tip} | ${r.tipCtrl} | \`${r.host}\` | ${r.hostCh.toFixed(2)} | ${r.sepM.toFixed(3)} | ${r.dHdeg.toFixed(2)} | ${r.kind} |`,
    );
  }
}
md.push("");
md.push("## C. Far unwired tips (free ends / out of snap)");
md.push("");
if (!unwiredFar.length) md.push("(none)");
else {
  md.push("| via | tip | tip ctrl | nearest | sep m | dH ° |");
  md.push("| --- | --- | --- | --- | ---: | ---: |");
  for (const r of unwiredFar) {
    md.push(
      `| \`${r.via}\` | ${r.tip} | ${r.tipCtrl} | \`${r.nearestHost}\` | ${r.sepM.toFixed(3)} | ${r.dHdeg.toFixed(2)} |`,
    );
  }
}
md.push("");

writeFileSync(`${outDir}tmc_nontangent_joins.md`, md.join("\n"));
console.log(`\n# wrote ${outDir}tmc_nontangent_joins.json`);
console.log(`# wrote ${outDir}tmc_nontangent_joins.md`);
