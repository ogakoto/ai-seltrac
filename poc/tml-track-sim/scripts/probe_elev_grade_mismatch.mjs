/**
 * Probe HUD elev vs grade consistency on TT1 / Up.
 * Run: npx tsx scripts/probe_elev_grade_mismatch.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hydrateTrackNetwork } from "../src/network/serializeNetwork.ts";
import { elevFromKnots, gradeFromKnots } from "../src/geometry/verticalProfile.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const n = hydrateTrackNetwork(
  JSON.parse(readFileSync(join(root, ".local/tml_network.json"), "utf8")),
);

function probe(name, s0, s1, step = 1) {
  const t = n.tracks[name];
  console.log(`\n=== ${name} ${s0}..${s1} ===`);
  console.log(
    "s | z | dz/ds% | HUD grade% | vaLabel | knotGrade% | mismatch?",
  );
  let prev = null;
  for (let s = s0; s <= s1 + 1e-9; s += step) {
    const ss = Math.min(s, s1);
    const p = t.poseAt(ss);
    let dzds = null;
    if (prev) {
      dzds = ((p.z - prev.z) / (ss - prev.s)) * 100;
    }
    const knotG = t.elevKnots?.length
      ? gradeFromKnots(t.elevKnots, ss)
      : null;
    const bad =
      dzds != null &&
      Math.abs(p.gradePercent) < 0.05 &&
      Math.abs(dzds) > 0.15;
    console.log(
      `${ss.toFixed(2)} | ${p.z.toFixed(4)} | ${dzds?.toFixed(3) ?? "—"} | ${p.gradePercent.toFixed(4)} | ${p.vaLabel} | ${knotG?.toFixed(4) ?? "—"} | ${bad ? "BAD" : ""}`,
    );
    prev = { s: ss, z: p.z };
  }
}

// TT1 first VC: PVC@92135.9 g=0 → PVT@92154.1 g=2.9374
probe("TMC_TT1", 92135, 92155, 1);
// TT1 flat POB→PVC
probe("TMC_TT1", 92147.6, 92155, 0.5);
// Up sample around a known VC start if present
const up = n.tracks.TML_Up;
if (up?.vaElements?.length) {
  const vc = up.vaElements.find((e) => e.kind === "curve" && Math.abs(e.g0) < 0.01);
  if (vc) probe("TML_Up", vc.s0, Math.min(vc.s0 + 20, vc.s1), 1);
}
