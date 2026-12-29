/**
 * Summarize expanded package: new tracks, trims, switches, tip anomalies.
 * Usage: npx tsx scripts/analyze_expanded.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import {
  buildTrackNetwork,
  nearestOnTrack,
} from "../src/network/trackNetwork.ts";
import { hypot } from "../src/geometry/math.ts";

const PREVIOUS_POC = new Set([
  "A16_S1",
  "A16_S2",
  "AUS_POCKET_TRACK_C1",
  "AUS_POCKET_TRACK_C2",
  "AUS_POCKET_TRACK_C3",
  "AUS_POCKET_TRACK_C4",
  "CIO_POCKET_TRACK",
  "CIO_POCKET_TRACK_XOVER_A",
  "CIO_POCKET_TRACK_XOVER_B",
  "ETS_XOVER_A",
  "ETS_XOVER_B",
  "EWL_HUH_XOVER_A",
  "EWL_HUH_XOVER_B",
  "EWL_KAT_SIDING",
  "EWL_KAT_XOVER",
  "HEO_XOVER_MX3",
  "HHS_Emg_Launching_Track",
  "HHS_Launching_Track",
  "HHS_Retreival_Track",
  "KSR_XOVER_MX18A",
  "KSR_XOVER_MX19A",
  "KSR_XOVER_MX19B",
  "MEF_XOVER_MX5A",
  "MEF_XOVER_MX5B",
  "MOL_EAL_Connection",
  "NAC_XOVER_MX3A",
  "NAC_XOVER_MX3B",
  "PHD_E1_E3",
  "PHD_POCKET_TRACK",
  "PHD_POCKET_TRACK_MX17B",
  "PHD_POCKET_TRACK_MX17C",
  "PHD_POCKET_TRACK_MX17E",
  "PHD_POCKET_TRACK_MX17F",
  "PHD_POCKET_TRACK_MX17G",
  "PHD_POCKET_TRACK_MX17H",
  "PHD_SZ",
  "PHD_W1",
  "SIH_XOVER_TX31A",
  "SIH_XOVER_TX31B",
  "SPHD_E05",
  "TAW_XOVER_MX1A",
  "TAW_XOVER_MX1B",
  "TIS_Pocket_Track",
  "TIS_Pocket_Track_TX26A",
  "TIS_Pocket_Track_TX26B",
  "TIS_Pocket_Track_TX26C",
  "TLT_XOVER_MX13A",
  "TLT_XOVER_MX13B",
  "TMC_TT1",
  "TMC_TT_XOVER_2",
  "TMC_TT_XOVER_4A",
  "TMC_TT_XOVER_4B",
  "TML_Down",
  "TML_Up",
  "TUM_XOVER_TX32A",
  "TUM_XOVER_TX32B",
  "TWW_EMG_SIDING",
  "TWW_LOOP_TRACK",
  "TWW_XOVER_MX10A",
  "TWW_XOVER_MX10B",
  "TWW_XOVER_MX9A",
  "TWW_XOVER_MX9B",
  "WKS_XOVER_MX4A",
  "WKS_XOVER_MX4B",
  "XPHD01",
  "XTMS01_01",
  "XTMS02_01",
  "YUL_XOVER_TX22A",
  "YUL_XOVER_TX22B",
]);

function headingDeltaDeg(a, b) {
  const d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (Math.abs(d) * 180) / Math.PI;
}

const { alignments } = normalizeNonMainlineToMainSense(
  parseAlignmentCsv(
    readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
  ),
);
const network = buildTrackNetwork(alignments, 2);
const names = Object.keys(network.tracks).sort((a, b) => a.localeCompare(b));
const newly = names.filter((n) => !PREVIOUS_POC.has(n));

console.log("# alignments in network", names.length);
console.log("# newly added", newly.length);
console.log(newly.join("\n"));
console.log("\n# switches", network.switches.length);
console.log("# transfers", network.transfers.length);

const newSwitches = network.switches.filter(
  (s) => newly.some((n) => s.id.includes(n.toLowerCase()) || s.controlTrackId === n || s.trackId === n),
);
console.log("\n# switches involving new tracks", newSwitches.length);
for (const s of newSwitches.slice(0, 80)) {
  console.log(
    `  ${s.id} host=${s.trackId}@${s.chainage.toFixed(2)} ctrl=${s.controlType ?? "-"} on=${s.controlTrackId ?? "-"}`,
  );
}

// Tip audit for new tracks
const tipRows = [];
for (const id of newly) {
  const via = network.tracks[id];
  const ctrls = via.controlLocal;
  for (const which of ["start", "end"]) {
    const tipS = which === "start" ? via.sMin : via.sMax;
    const pose = via.poseAt(tipS);
    const c = which === "start" ? ctrls[0] : ctrls[ctrls.length - 1];
    const wired = network.transfers.some(
      (t) =>
        (t.fromTrack === id && Math.abs(t.fromS - tipS) < 0.5) ||
        (t.toTrack === id && Math.abs(t.toS - tipS) < 0.5),
    );
    let best = { host: null, dist: Infinity, dH: 0, s: 0 };
    for (const [hid, host] of Object.entries(network.tracks)) {
      if (hid === id) continue;
      const n = nearestOnTrack(host, pose.x, pose.y);
      if (n.dist >= best.dist) continue;
      const hp = host.poseAt(n.s);
      best = {
        host: hid,
        dist: n.dist,
        dH: headingDeltaDeg(pose.heading, hp.heading),
        s: n.s,
      };
    }
    tipRows.push({
      id,
      which,
      tip: `${c?.type ?? "?"}@${(c?.chainage ?? tipS).toFixed(2)}`,
      wired,
      host: best.host,
      sep: best.dist,
      dH: best.dH,
      hostS: best.s,
      onlyPobPoe: ctrls.length === 2 && ctrls[0].type === "POB" && ctrls[1].type === "POE",
    });
  }
}

const wiredOk = tipRows.filter((r) => r.wired);
const freeFar = tipRows.filter((r) => !r.wired && r.sep > 1.0);
const freeNear = tipRows.filter((r) => !r.wired && r.sep <= 1.0);
const pobPoe = tipRows.filter((r) => r.onlyPobPoe);

console.log("\n# new-track tips wired", wiredOk.length);
console.log("# new-track tips free but ≤1m of something", freeNear.length);
for (const r of freeNear) {
  console.log(
    `  ${r.id} ${r.which} ${r.tip} → ${r.host}@${r.hostS.toFixed(1)} sep=${r.sep.toFixed(3)} dH=${r.dH.toFixed(2)}°`,
  );
}
console.log("# new-track tips free >1m (likely real stubs / yard ends)", freeFar.length);
for (const r of freeFar) {
  console.log(
    `  ${r.id} ${r.which} ${r.tip} nearest ${r.host} sep=${r.sep.toFixed(3)} dH=${r.dH.toFixed(2)}°`,
  );
}

// Wired join quality (all)
let badWired = 0;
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
  const tipS = tipWhich === "start" ? via.sMin : via.sMax;
  const tip = via.poseAt(tipS);
  const hp = host.poseAt(sw.chainage);
  const sep = hypot(tip.x - hp.x, tip.y - hp.y);
  const dH = headingDeltaDeg(tip.heading, hp.heading);
  if (sep > 0.05 || dH > 0.5) {
    badWired++;
    console.log(
      `WIRED OFFSET ${sw.id} sep=${sep.toFixed(3)} dH=${dH.toFixed(2)}°`,
    );
  }
}
console.log("\n# wired joins with sep>0.05 or dH>0.5°", badWired);

const residualHot = [];
for (const [id, t] of Object.entries(network.tracks)) {
  const maxR = Math.max(0, ...(t.residuals?.map((r) => r.dist) ?? [0]));
  if (maxR > 0.05) residualHot.push({ id, maxR });
}
residualHot.sort((a, b) => b.maxR - a.maxR);
console.log("\n# residual >5cm", residualHot.length);
for (const r of residualHot.slice(0, 30)) {
  console.log(`  ${r.id} maxR=${r.maxR.toFixed(3)}m`);
}

mkdirSync(new URL("../.local", import.meta.url), { recursive: true });
writeFileSync(
  new URL("../.local/expanded_analysis.json", import.meta.url),
  JSON.stringify(
    {
      total: names.length,
      newly,
      switchCount: network.switches.length,
      newSwitches: newSwitches.map((s) => s.id),
      tipRows,
      residualHot,
      badWired,
    },
    null,
    2,
  ),
);
console.log("\nwrote .local/expanded_analysis.json");
