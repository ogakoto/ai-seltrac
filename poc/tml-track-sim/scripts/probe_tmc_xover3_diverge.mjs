/**
 * Find diverge station of TMC_TT_XOVER_3 from TMC_TT2; check network wiring.
 */
import { readFileSync } from "node:fs";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import {
  buildTrackNetwork,
  nearestOnTrack,
} from "../src/network/trackNetwork.ts";

const { alignments } = prepareTmlAlignments(
  readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
);
const origin = {
  easting: alignments.find((a) => a.name === "TML_Down").points[0].easting,
  northing: alignments.find((a) => a.name === "TML_Down").points[0].northing,
};
const x = buildAlignment(
  "TMC_TT_XOVER_3",
  alignments.find((a) => a.name === "TMC_TT_XOVER_3").points,
  0.5,
  origin,
);
const tt2 = buildAlignment(
  "TMC_TT2",
  alignments.find((a) => a.name === "TMC_TT2").points,
  0.5,
  origin,
);
const tt1 = buildAlignment(
  "TMC_TT1",
  alignments.find((a) => a.name === "TMC_TT1").points,
  0.5,
  origin,
);

function absDh(a, b) {
  let d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  d = (Math.abs(d) * 180) / Math.PI;
  return Math.min(d, Math.abs(180 - d));
}

console.log("=== dense leave from TT2 ===");
let lastOn = null;
for (let s = x.sMin; s <= x.sMax; s += 0.25) {
  const p = x.poseAt(s);
  const n = nearestOnTrack(tt2, p.x, p.y);
  const dH = absDh(p.heading, tt2.poseAt(n.s).heading);
  const on = n.dist <= 0.5 && dH <= 1.0;
  if (on) lastOn = { s, sep: n.dist, dH, hostS: n.s };
  else if (lastOn && s - lastOn.s < 1) {
    console.log(
      `  leaves TT2 after X@${lastOn.s.toFixed(2)} (sep=${lastOn.sep.toFixed(3)} dH=${lastOn.dH.toFixed(2)} host@${lastOn.hostS.toFixed(2)})`,
    );
    console.log(
      `  first off X@${s.toFixed(2)} sep=${n.dist.toFixed(3)} dH=${dH.toFixed(2)}`,
    );
    break;
  }
}

console.log("\n=== approach to TT1 (end) ===");
for (let s = 100; s <= x.sMax; s += 5) {
  const p = x.poseAt(s);
  const n1 = nearestOnTrack(tt1, p.x, p.y);
  const n2 = nearestOnTrack(tt2, p.x, p.y);
  console.log(
    `  X@${s.toFixed(0)} TT1 sep=${n1.dist.toFixed(3)}@${n1.s.toFixed(1)} TT2 sep=${n2.dist.toFixed(3)}@${n2.s.toFixed(1)}`,
  );
}

const net = buildTrackNetwork(alignments, 2);
const via = net.tracks.TMC_TT_XOVER_3;
console.log("\n=== network TMC_TT_XOVER_3 ===");
console.log(
  via
    ? `live ${via.sMin.toFixed(2)}..${via.sMax.toFixed(2)}`
    : "MISSING from network",
);
for (const s of net.switches.filter((s) => /tt_xover_3|tt2|tt1/i.test(s.id))) {
  if (!/xover_3|tt2_|tt1_/i.test(s.id) && !s.id.includes("tmc_tt_xover_3")) continue;
  console.log(
    `  ${s.id} host=${s.trackId}@${s.chainage.toFixed(2)} ${s.controlType} ctrl=${s.controlTrackId}`,
  );
}
for (const t of net.transfers.filter(
  (t) =>
    t.fromTrack === "TMC_TT_XOVER_3" ||
    t.toTrack === "TMC_TT_XOVER_3" ||
    t.fromTrack === "TMC_TT2" ||
    t.toTrack === "TMC_TT2",
)) {
  if (
    ![t.fromTrack, t.toTrack].includes("TMC_TT_XOVER_3") &&
    ![t.fromTrack, t.toTrack].includes("TMC_TT2")
  )
    continue;
  if (
    !["TMC_TT_XOVER_3", "TMC_TT2", "TMC_TT1", "TMC_Stabling_Track_2"].includes(
      t.fromTrack,
    ) &&
    !["TMC_TT_XOVER_3", "TMC_TT2", "TMC_TT1", "TMC_Stabling_Track_2"].includes(
      t.toTrack,
    )
  )
    continue;
  console.log(
    `  ${t.fromTrack}@${t.fromS.toFixed(2)} ↔ ${t.toTrack}@${t.toS.toFixed(2)} (${t.switchId})`,
  );
}

// Compare: would a synthetic start trim at leave help switch seating?
const leaveS = lastOn?.s ?? 52;
console.log(`\n=== trim proposal ===`);
console.log(
  `  Current stub trim needs POB→PC fully on host; PC@104 is already ~3m off — no trim fires.`,
);
console.log(
  `  Real diverge ≈ X@${leaveS?.toFixed(1)} (no sheet control there).`,
);
console.log(
  `  Options: (1) keep as virtual tangent on TT2 until curve; switch at start POB=TT2:PT@92194`,
);
console.log(
  `          (2) truncate start to leaveS≈${leaveS?.toFixed(1)} (synthetic tip) — drops ~${leaveS?.toFixed(0)}m overlay`,
);
console.log(
  `          (3) cannot trim to PC@104 — that point is already off TT2 (~3m)`,
);
console.log(
  `  End PT@139 joins TT1 (sep~0.05), not TT2 — this is TT2↔TT1 scissors.`,
);
