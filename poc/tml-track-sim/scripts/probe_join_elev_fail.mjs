/**
 * Probe HUH / KAT join elev vs mains.
 * Run: npx tsx scripts/probe_join_elev_fail.mjs
 */
import { readFileSync } from "node:fs";
import { hydrateTrackNetwork } from "../src/network/serializeNetwork.ts";
import { nearestOnTrack } from "../src/network/trackNetwork.ts";

const n = hydrateTrackNetwork(
  JSON.parse(
    readFileSync(new URL("../.local/tml_network.json", import.meta.url), "utf8"),
  ),
);

function tip(name, which) {
  const t = n.tracks[name];
  const s = which === "start" ? t.sMin : t.sMax;
  const p = t.poseAt(s);
  return { name, s, z: p.z, x: p.x, y: p.y, p };
}

function vsHost(tipPose, hostName) {
  const host = n.tracks[hostName];
  const near = nearestOnTrack(host, tipPose.x, tipPose.y);
  const hp = host.poseAt(near.s);
  return {
    host: hostName,
    hostS: near.s,
    hostZ: hp.z,
    sep: near.dist,
    dz: tipPose.z - hp.z,
  };
}

for (const [via, end, hosts] of [
  ["EWL_HUH_XOVER_A", "start", ["TML_Up", "TML_Down"]],
  ["EWL_HUH_XOVER_A", "end", ["TML_Up", "TML_Down"]],
  ["EWL_HUH_XOVER_B", "start", ["TML_Up", "TML_Down"]],
  ["EWL_HUH_XOVER_B", "end", ["TML_Up", "TML_Down"]],
  ["EWL_KAT_XOVER", "start", ["TML_Up", "TML_Down"]],
  ["EWL_KAT_XOVER", "end", ["TML_Up", "TML_Down"]],
  ["EWL_KAT_SIDING", "start", ["TML_Up", "TML_Down"]],
  ["EWL_KAT_SIDING", "end", ["TML_Up", "TML_Down"]],
]) {
  const t = tip(via, end);
  console.log(`\n${via} ${end} @${t.s.toFixed(2)} z=${t.z.toFixed(4)}`);
  for (const h of hosts) {
    const r = vsHost(t, h);
    if (r.sep > 2) continue;
    console.log(
      `  → ${r.host}@${r.hostS.toFixed(2)} z=${r.hostZ.toFixed(4)} sep=${r.sep.toFixed(3)} Δz=${r.dz.toFixed(4)}`,
    );
  }
}
