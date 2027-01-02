/**
 * Map truncated TT1/TT2 VA head onto through-partner hosts.
 * Run: npx tsx scripts/probe_tt_va_truncation.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import { buildAlignment } from "../src/geometry/alignment.ts";
import {
  buildTrackNetwork,
  nearestOnTrack,
  THROUGH_CONTINUITY_PAIRS,
} from "../src/network/trackNetwork.ts";
import { parseVerticalAlignmentCsv } from "../src/data/parseVerticalAlignmentCsv.ts";
import { buildVerticalProfile } from "../src/geometry/verticalProfile.ts";
import {
  applyVerticalElevationToNetwork,
  profilesFromVerticalCsv,
} from "../src/data/applyVerticalElevation.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ha = readFileSync(join(root, "src/data/tml_alignment.csv"), "utf8");
const va = readFileSync(join(root, "src/data/tml_vertical_alignment.csv"), "utf8");

const prepared = prepareTmlAlignments(ha);
const rawNet = buildTrackNetwork(prepared.alignments, 2);
const profiles = profilesFromVerticalCsv(va);
const net = applyVerticalElevationToNetwork(
  rawNet,
  profiles,
  prepared.alignments,
);

const vaAll = parseVerticalAlignmentCsv(va);
const origin = {
  easting: prepared.alignments.find((a) => a.name === "TML_Down").points[0]
    .easting,
  northing: prepared.alignments.find((a) => a.name === "TML_Down").points[0]
    .northing,
};

function absDh(a, b) {
  let d =
    ((((a - b + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
    Math.PI;
  return (Math.abs(d) * 180) / Math.PI;
}

for (const { a: ttName, b: hostName } of THROUGH_CONTINUITY_PAIRS) {
  const sheet = prepared.alignments.find((x) => x.name === ttName);
  const vaAln = vaAll.find((x) => x.name === ttName);
  const tt = net.tracks[ttName];
  const host = net.tracks[hostName];
  const full = buildAlignment(ttName, sheet.points, 1, origin);
  const profile = buildVerticalProfile(vaAln);

  console.log("\n===", ttName, "<->", hostName, "===");
  console.log({
    vaSpan: [vaAln.points[0].chainage, vaAln.points.at(-1).chainage],
    sheetHA: [full.sMin, full.sMax],
    netTT: [tt.sMin, tt.sMax],
    host: [host.sMin, host.sMax],
    truncatedHeadM: tt.sMin - full.sMin,
    truncatedTailM: full.sMax - tt.sMax,
  });

  // Sample truncated head of full TT onto host
  const head0 = full.sMin;
  const head1 = tt.sMin;
  console.log("truncated head samples (full TT → host):");
  for (const s of [
    head0,
    head0 + 10,
    0.5 * (head0 + head1),
    head1 - 1,
    head1,
  ]) {
    if (s < full.sMin || s > full.sMax) continue;
    const p = full.poseAt(s);
    const n = nearestOnTrack(host, p.x, p.y);
    const hp = host.poseAt(n.s);
    const zVa = profile.elevAt(s);
    console.log(
      `  TT@${s.toFixed(2)} → host@${n.s.toFixed(2)} sep=${n.dist.toFixed(3)} dH=${absDh(p.heading, hp.heading).toFixed(2)}° zVA=${zVa.toFixed(3)} hostZ=${(hp.z ?? 0).toFixed(3)}`,
    );
  }

  // Does host share continuous chainage with TT?
  console.log("host tip elev / VA at join:");
  const tip = tt.poseAt(tt.sMin);
  const n = nearestOnTrack(host, tip.x, tip.y);
  console.log({
    ttTip: { s: tt.sMin, z: tip.z },
    hostNear: { s: n.s, dist: n.dist, z: host.poseAt(n.s).z },
    vaAtTip: profile.elevAt(tt.sMin),
    vaAtPob: profile.elevAt(full.sMin),
  });

  // Walk host: where on host coincides with truncated TT head?
  let on = 0;
  let off = 0;
  const STEP = 2;
  for (let s = host.sMin; s <= host.sMax + 1e-9; s += STEP) {
    const p = host.poseAt(Math.min(s, host.sMax));
    const n2 = nearestOnTrack(full, p.x, p.y);
    if (n2.dist < 0.5 && n2.s >= head0 - 1 && n2.s <= head1 + 1) on++;
    else off++;
  }
  console.log(
    `host stations coincident with truncated TT head: ~${on * STEP}m of ${((host.sMax - host.sMin)).toFixed(0)}m host`,
  );

  // Host elev along approach → seam (should follow VA, not flat tip)
  console.log("host elev walk (approach → seam):");
  const seam = nearestOnTrack(host, tt.poseAt(tt.sMin).x, tt.poseAt(tt.sMin).y).s;
  for (const s of [
    host.sMin,
    Math.max(host.sMin, seam - 80),
    Math.max(host.sMin, seam - 40),
    Math.max(host.sMin, seam - 20),
    Math.max(host.sMin, seam - 5),
    seam,
  ]) {
    const hp = host.poseAt(s);
    const n2 = nearestOnTrack(full, hp.x, hp.y);
    const zVa = profile.elevAt(n2.s);
    console.log(
      `  host@${s.toFixed(2)} z=${(hp.z ?? 0).toFixed(3)}  (nearest TT@${n2.s.toFixed(2)} sep=${n2.dist.toFixed(3)} zVA=${zVa.toFixed(3)})`,
    );
  }
}

console.log(
  "\nva warnings:\n",
  net.warnings.filter((w) => String(w).includes("[va]")).join("\n"),
);
