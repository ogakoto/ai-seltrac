/**
 * Reconstruct TML alignments with the sim geometry kernel and report
 * join quality: tip→main distance / heading, residuals, EQN continuity.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

// Use ts via vite-node or plain transpile — fall back to dynamic import of built pieces.
// We'll inline a minimal CSV parse + call compiled TS through tsx if available.

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const csvPath = process.argv[2] || "C:/Users/Timo/OneDrive/test_alignment.csv";

const require = createRequire(import.meta.url);

async function loadModules() {
  // Prefer tsx-registered TS source
  try {
    const parse = await import("../src/data/parseAlignmentCsv.ts");
    const geom = await import("../src/geometry/alignment.ts");
    const math = await import("../src/geometry/math.ts");
    const net = await import("../src/network/trackNetwork.ts");
    return { parse, geom, math, net };
  } catch (e) {
    console.error("Failed to import TS modules directly:", e.message);
    throw e;
  }
}

function angDiffDeg(a, b) {
  let d = ((a - b + Math.PI) % (2 * Math.PI)) - Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return (Math.abs(d) * 180) / Math.PI;
}

function tipPose(model, atStart) {
  const s = atStart ? model.sMin : model.sMax;
  const p = model.poseAt(s);
  return { ...p, s, atStart };
}

async function main() {
  const { parse, geom, math, net } = await loadModules();
  const text = readFileSync(csvPath, "utf8");
  const alignments = parse.parseAlignmentCsv(text);
  console.log(`Parsed ${alignments.length} alignments from ${csvPath}`);

  const byName = Object.fromEntries(alignments.map((a) => [a.name, a]));
  const mains = ["TML_Up", "TML_Down"].filter((n) => byName[n]);
  if (mains.length === 0) {
    console.error("No TML_Up / TML_Down found");
    process.exit(1);
  }

  // Shared origin like NSL sim
  const originPts = mains.flatMap((n) => byName[n].points);
  const originE = originPts.reduce((s, p) => s + p.easting, 0) / originPts.length;
  const originN = originPts.reduce((s, p) => s + p.northing, 0) / originPts.length;

  const models = {};
  const residualReport = [];
  for (const a of alignments) {
    try {
      const m = geom.buildAlignment(a.name, a.points, 2, {
        easting: originE,
        northing: originN,
      });
      models[a.name] = m;
      const worst = [...m.residuals].sort((x, y) => y.errorM - x.errorM)[0];
      residualReport.push({
        name: a.name,
        nPts: a.points.length,
        elements: m.elements.length,
        sMin: m.sMin,
        sMax: m.sMax,
        maxResidual: worst?.errorM ?? 0,
        worstAt: worst?.chainage,
        worstType: worst?.pointType,
      });
    } catch (e) {
      residualReport.push({ name: a.name, error: String(e.message || e) });
    }
  }

  residualReport.sort((a, b) => (b.maxResidual ?? 0) - (a.maxResidual ?? 0));
  console.log("\n=== Reconstruction residuals (worst first, top 40) ===");
  for (const r of residualReport.slice(0, 40)) {
    if (r.error) {
      console.log(`  ${r.name}: BUILD FAIL — ${r.error}`);
      continue;
    }
    console.log(
      `  ${r.name.padEnd(40)} maxRes=${r.maxResidual.toFixed(4)}m ` +
        `els=${r.elements} range=${r.sMin.toFixed(1)}..${r.sMax.toFixed(1)} ` +
        (r.maxResidual > 0.05
          ? ` @${r.worstType}/${r.worstAt?.toFixed?.(1)}`
          : ""),
    );
  }

  const mainModels = mains.map((n) => models[n]).filter(Boolean);
  console.log("\n=== Branch / xover tip → TML main join quality ===");
  const joinRows = [];
  for (const [name, m] of Object.entries(models)) {
    if (mains.includes(name)) continue;
    if (!m?.samples?.length) continue;
    for (const atStart of [true, false]) {
      const tip = tipPose(m, atStart);
      let best = null;
      for (const mainName of mains) {
        const main = models[mainName];
        if (!main) continue;
        const snap = net.tangentSnapToTrack(main, tip, 120);
        if (!best || snap.dist < best.dist) {
          best = { ...snap, mainName, tip };
        }
      }
      if (!best || best.dist > 25) continue;
      const dH = Math.min(
        angDiffDeg(best.tip.heading, models[best.mainName].poseAt(best.s).heading),
        angDiffDeg(best.tip.heading + Math.PI, models[best.mainName].poseAt(best.s).heading),
      );
      const row = {
        via: name,
        tip: atStart ? "start" : "end",
        tipS: tip.s,
        main: best.mainName,
        mainS: best.s,
        distM: best.dist,
        dHdeg: dH,
        flag:
          best.dist > 0.15 && dH > 2
            ? "GAP+NONTANGENT"
            : best.dist > 0.15
              ? "POSITION_GAP"
              : dH > 2
                ? "NON_TANGENT"
                : "OK",
      };
      joinRows.push(row);
    }
  }
  joinRows.sort((a, b) => b.distM - a.distM || b.dHdeg - a.dHdeg);
  const bad = joinRows.filter((r) => r.flag !== "OK");
  const ok = joinRows.filter((r) => r.flag === "OK");
  console.log(`  tips within 25m of a main: ${joinRows.length}  OK=${ok.length}  issues=${bad.length}`);
  console.log("\n  -- Issues --");
  for (const r of bad.slice(0, 80)) {
    console.log(
      `  ${r.flag.padEnd(16)} ${r.via.padEnd(36)} ${r.tip.padEnd(5)} ` +
        `→ ${r.main} @${r.mainS.toFixed(2)}  d=${(r.distM * 1000).toFixed(1)}mm  dH=${r.dHdeg.toFixed(2)}°`,
    );
  }
  console.log("\n  -- Clean joins (sample) --");
  for (const r of ok.slice(0, 25)) {
    console.log(
      `  OK               ${r.via.padEnd(36)} ${r.tip.padEnd(5)} ` +
        `→ ${r.main} @${r.mainS.toFixed(2)}  d=${(r.distM * 1000).toFixed(1)}mm  dH=${r.dHdeg.toFixed(2)}°`,
    );
  }

  // Up vs Down corridor spacing / accidental coincidence
  console.log("\n=== TML_Up vs TML_Down corridor check ===");
  const up = models.TML_Up;
  const dn = models.TML_Down;
  if (up && dn) {
    let minDist = Infinity;
    let minAt = null;
    let closeCount = 0;
    const step = 5;
    for (let s = up.sMin; s <= up.sMax; s += step) {
      const p = up.poseAt(s);
      const near = net.nearestOnTrack(dn, p.x, p.y);
      if (near.dist < minDist) {
        minDist = near.dist;
        minAt = { upS: s, dnS: near.s, dist: near.dist };
      }
      if (near.dist < 0.3) closeCount++;
    }
    console.log(
      `  min separation≈${minDist.toFixed(3)}m at Up@${minAt.upS.toFixed(1)} / Down@${minAt.dnS.toFixed(1)}`,
    );
    console.log(`  samples within 0.3m: ${closeCount} (step=${step}m)`);
  }

  // MOS-era / never-built — keep out of the TML package
  const omitLegacy = new Set([
    "TMC_TT1_X",
    "TMC_TT2_X",
    "HIK_XOVER_A_X",
    "HIK_XOVER_B_X",
  ]);

  // Export separated TML package: mains + any via that joins cleanly or has tip within 5m
  const keep = new Set(mains);
  for (const r of joinRows) {
    if (r.distM <= 5 && !omitLegacy.has(r.via)) keep.add(r.via);
  }
  // Also keep named XOVER / POCKET / SIDING / Connection that touch mains
  for (const a of alignments) {
    const n = a.name.toUpperCase();
    if (
      n.includes("XOVER") ||
      n.includes("POCKET") ||
      n.includes("SIDING") ||
      n.includes("CONNECTION") ||
      n.includes("LOOP") ||
      n.startsWith("TME_") ||
      n.startsWith("TML_")
    ) {
      // only if geometrically near a main
      const m = models[a.name];
      if (!m) continue;
      for (const atStart of [true, false]) {
        const tip = tipPose(m, atStart);
        for (const mainName of mains) {
          const near = net.nearestOnTrack(models[mainName], tip.x, tip.y);
          if (near.dist <= 5 && !omitLegacy.has(a.name)) keep.add(a.name);
        }
      }
    }
  }
  for (const name of omitLegacy) keep.delete(name);

  const outDir = join(root, "src", "data");
  mkdirSync(outDir, { recursive: true });
  const outCsv = join(outDir, "tml_alignment.csv");

  // Rewrite filtered CSV from original rows
  const lines = text.split(/\r?\n/);
  const header = lines[0];
  const outLines = [header];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    // crude: Alignment Name is 2nd column
    const cols = [];
    let cur = "";
    let q = false;
    for (const ch of line) {
      if (ch === '"') {
        q = !q;
        continue;
      }
      if (ch === "," && !q) {
        cols.push(cur);
        cur = "";
        continue;
      }
      cur += ch;
    }
    cols.push(cur);
    const name = (cols[1] || "").trim();
    if (keep.has(name)) outLines.push(line);
  }
  writeFileSync(outCsv, outLines.join("\n") + "\n", "utf8");
  console.log(`\n=== Wrote ${outCsv}`);
  console.log(`  kept ${keep.size} alignments:`);
  console.log([...keep].sort().map((n) => `    ${n}`).join("\n"));

  const reportPath = join(root, "scripts", "tml_join_report.json");
  writeFileSync(
    reportPath,
    JSON.stringify(
      {
        csvPath,
        origin: { easting: originE, northing: originN },
        residuals: residualReport,
        joins: joinRows,
        kept: [...keep].sort(),
      },
      null,
      2,
    ),
  );
  console.log(`  report → ${reportPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
