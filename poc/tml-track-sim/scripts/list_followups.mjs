/**
 * Follow-up inventory against the live network (main + via-via stub trim).
 * Usage: npx tsx scripts/list_followups.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import {
  buildTrackNetwork,
  nearestOnTrack,
  snapTipToHost,
  tangentSnapToTrack,
} from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const { alignments } = normalizeNonMainlineToMainSense(
  parseAlignmentCsv(
    readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
  ),
);
const network = buildTrackNetwork(alignments, 2);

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

function tipWired(viaId, which) {
  const via = network.tracks[viaId];
  if (!via) return false;
  const tipS = which === "start" ? via.sMin : via.sMax;
  return network.transfers.some(
    (t) =>
      (t.fromTrack === viaId && Math.abs(t.fromS - tipS) < 0.5) ||
      (t.toTrack === viaId && Math.abs(t.toS - tipS) < 0.5),
  );
}

const followups = {
  wiredOffset: [],
  nearMiss: [],
  planOnly: [],
  residualHot: [],
  leftoverPoePob: [],
};

// A) Wired switches: tip vs host pose
for (const sw of network.switches) {
  const enter = network.transfers.find(
    (t) => t.switchId === sw.id && t.toTrack !== sw.trackId,
  );
  if (!enter) continue;
  const via = network.tracks[enter.toTrack];
  const host = network.tracks[sw.trackId];
  if (!via || !host) continue;
  const tipWhich =
    Math.abs(enter.toS - via.sMin) <= Math.abs(enter.toS - via.sMax)
      ? "start"
      : "end";
  const tip = tipMeta(via, tipWhich);
  const hostPose = host.poseAt(sw.chainage);
  const sep = hypot(tip.x - hostPose.x, tip.y - hostPose.y);
  const dH = Math.min(
    headingDeltaDeg(tip.heading, hostPose.heading),
    headingDeltaDeg(tip.heading, hostPose.heading + Math.PI),
  );
  if (sep > 0.05 || dH > 0.5) {
    followups.wiredOffset.push({
      via: via.name,
      tip: tipWhich,
      tipCtrl: `${tip.type}@${tip.ch.toFixed(2)}`,
      host: sw.trackId,
      hostCh: sw.chainage,
      swCtrl: sw.controlType
        ? `${sw.controlTrackId}:${sw.controlType}`
        : "—",
      sepM: sep,
      dHdeg: dH,
      switchId: sw.id,
    });
  }
}

// B/C) Unwired tips near any track in network
const hostIds = network.trackOrder.filter((id) => network.tracks[id]);
for (const viaId of hostIds) {
  if (viaId === "TML_Up" || viaId === "TML_Down") continue;
  const via = network.tracks[viaId];
  if (!via) continue;

  const worst = [...via.residuals].sort((a, b) => b.errorM - a.errorM)[0];
  if (worst && worst.errorM > 0.05) {
    followups.residualHot.push({
      via: viaId,
      type: worst.type,
      ch: worst.chainage,
      errM: worst.errorM,
    });
  }

  for (const which of ["start", "end"]) {
    if (tipWired(viaId, which)) continue;
    const tip = tipMeta(via, which);
    let best = null;
    for (const hostId of hostIds) {
      if (hostId === viaId) continue;
      const host = network.tracks[hostId];
      const join = snapTipToHost(host, {
        x: tip.x,
        y: tip.y,
        heading: tip.heading,
        chainage: tip.ch,
        viaControlType: tip.type,
        viaId,
      });
      if (!best || join.dist < best.dist) {
        best = { hostId, ...join };
      }
    }
    if (!best || best.dist > 5) continue;

    const row = {
      via: viaId,
      tip: which,
      tipCtrl: `${tip.type}@${tip.ch.toFixed(2)}`,
      host: best.hostId,
      hostCh: best.s,
      sepM: best.dist,
      dHdeg: best.dH,
      reason:
        best.dist > 1.0
          ? "sep>1m / possible vertical or wrong host"
          : best.dH > 2.0
            ? "dH>2°"
            : "near but not auto-wired",
    };
    if (best.dist > 1.0 && best.dH < 1.0) followups.planOnly.push(row);
    else followups.nearMiss.push(row);
  }
}

// Leftover POB/POE tips that still exist after trim (may be real ends or missed stubs)
for (const viaId of hostIds) {
  if (viaId === "TML_Up" || viaId === "TML_Down") continue;
  const via = network.tracks[viaId];
  if (!via) continue;
  for (const which of ["start", "end"]) {
    const tip = tipMeta(via, which);
    if (tip.type !== "POB" && tip.type !== "POE") continue;
    const wired = tipWired(viaId, which);
    let best = null;
    for (const hostId of hostIds) {
      if (hostId === viaId) continue;
      const sn = tangentSnapToTrack(network.tracks[hostId], tip, 120);
      if (!best || sn.dist < best.dist) best = { hostId, ...sn };
    }
    followups.leftoverPoePob.push({
      via: viaId,
      tip: which,
      tipCtrl: `${tip.type}@${tip.ch.toFixed(2)}`,
      wired,
      nearestHost: best?.hostId ?? "—",
      sepM: best?.dist ?? Infinity,
      dHdeg: best?.dH ?? Infinity,
    });
  }
}

followups.wiredOffset.sort((a, b) => b.sepM - a.sepM);
followups.nearMiss.sort((a, b) => b.sepM - a.sepM);
followups.planOnly.sort((a, b) => b.sepM - a.sepM);
followups.residualHot.sort((a, b) => b.errM - a.errM);
followups.leftoverPoePob.sort((a, b) => a.via.localeCompare(b.via));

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
            if (c === "sepM" || c === "errM") return v.toFixed(3);
            if (c === "dHdeg") return v.toFixed(2);
            if (c === "hostCh" || c === "ch") return v.toFixed(2);
            return String(v);
          }
          return v == null ? "—" : String(v);
        })
        .join("\t"),
    );
  }
}

printSection(
  "A. Wired joins with residual offset / bearing gap (sep>0.05m or dH>0.5°)",
  followups.wiredOffset,
  ["via", "tip", "tipCtrl", "host", "hostCh", "swCtrl", "sepM", "dHdeg", "switchId"],
);

printSection(
  "B. Near tips NOT wired (sep≤5m to some network track)",
  followups.nearMiss,
  ["via", "tip", "tipCtrl", "host", "hostCh", "sepM", "dHdeg", "reason"],
);

printSection(
  "C. Plan-close / likely vertical or non-join (sep>1m, dH≈0)",
  followups.planOnly,
  ["via", "tip", "tipCtrl", "host", "hostCh", "sepM", "dHdeg"],
);

printSection(
  "D. Remaining POB/POE tips after stub trim",
  followups.leftoverPoePob,
  ["via", "tip", "tipCtrl", "wired", "nearestHost", "sepM", "dHdeg"],
);

printSection(
  "E. Via reconstruction residuals >5cm",
  followups.residualHot,
  ["via", "type", "ch", "errM"],
);

const summary = {
  switches: network.switches.length,
  wiredOffset: followups.wiredOffset.length,
  nearMiss: followups.nearMiss.length,
  planOnly: followups.planOnly.length,
  leftoverPoePob: followups.leftoverPoePob.length,
  residualHot: followups.residualHot.length,
};
console.log("\n# summary", JSON.stringify(summary));

const outDir = fileURLToPath(new URL("../.local/", import.meta.url));
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}followups.json`, JSON.stringify({ summary, ...followups }, null, 2));
console.log(`# wrote ${outDir}followups.json`);
