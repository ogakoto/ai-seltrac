/**
 * Validate HA cant smoothness (abrupt ΔC, SS zero, CC same-C, range).
 * Proprietary detail → .local/cant_validation.md
 *
 * Run: npx tsx scripts/validate_cant.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import { readFileSync } from "node:fs";
import {
  buildCantKnots,
  cantFromKnots,
  cantHoldsFor,
  cantRunoutsFor,
} from "../src/geometry/cantProfile.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, ".local");
const csv = readFileSync(join(root, "src/data/tml_alignment.csv"), "utf8");

const ABRUPT_EPS_MM = 1.0;
const SS_EPS_MM = 0.5;

/**
 * @typedef {{ severity: "fail" | "warn" | "info"; code: string; alignment: string; detail: string }} Finding
 */
/** @type {Finding[]} */
const findings = [];

function add(severity, code, alignment, detail) {
  findings.push({ severity, code, alignment, detail });
}

const prepared = prepareTmlAlignments(csv);

for (const aln of prepared.alignments) {
  const pts = aln.points;
  const knots = buildCantKnots(aln);

  for (const p of pts) {
    if (p.cantMm == null) continue;
    if (p.cantMm < -1e-6) {
      add("fail", "signed_cant", aln.name, `${p.type}@${p.chainage}: cant ${p.cantMm}`);
    }
    if (p.cantMm > 150 + 1e-6) {
      add("fail", "cant_range", aln.name, `${p.type}@${p.chainage}: cant ${p.cantMm} > 150`);
    }
    if (
      p.radius != null &&
      p.radius !== 0 &&
      (p.type === "SC" || p.type === "CC") &&
      p.cantMm == null
    ) {
      // unreachable — cantMm null skipped above
    }
  }

  for (const p of pts) {
    if (p.radius == null || p.radius === 0) continue;
    if (p.type !== "SC" && p.type !== "CC") continue;
    if (p.cantMm != null) continue;
    add(
      "warn",
      "blank_cant_on_r",
      aln.name,
      `${p.type}@${p.chainage.toFixed(3)} has R but blank cant`,
    );
  }

  // SS: reconstructed cant ≈ 0
  for (const p of pts) {
    if (p.type !== "SS") continue;
    const c = cantFromKnots(knots, p.chainage);
    if (Math.abs(c) > SS_EPS_MM) {
      add(
        "fail",
        "ss_nonzero_cant",
        aln.name,
        `SS@${p.chainage.toFixed(3)} cant=${c.toFixed(2)} mm`,
      );
    } else {
      add(
        "info",
        "ss_ok",
        aln.name,
        `SS@${p.chainage.toFixed(3)} cant≈0`,
      );
    }
  }

  // CC: same-C hold (incoming vs CC label) — informational when equal
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.type !== "CC") continue;
    const cCc = p.cantMm != null ? Math.abs(p.cantMm) : cantFromKnots(knots, p.chainage);
    let incoming = 0;
    for (let j = i - 1; j >= 0; j--) {
      const q = pts[j];
      if (q.type === "SC" || q.type === "CC") {
        incoming = q.cantMm != null ? Math.abs(q.cantMm) : 0;
        break;
      }
      if (q.type === "TS" || q.type === "ST" || q.type === "SS") break;
    }
    const d = Math.abs(cCc - incoming);
    if (d > ABRUPT_EPS_MM) {
      add(
        "fail",
        "cc_delta",
        aln.name,
        `CC@${p.chainage.toFixed(3)} ΔC=${d.toFixed(1)} (in ${incoming} → cc ${cCc})`,
      );
    } else {
      add(
        "info",
        "cc_hold",
        aln.name,
        `CC@${p.chainage.toFixed(3)} hold ${cCc} mm`,
      );
    }
  }

  // Abrupt: sample dense along knots; flag jumps between consecutive knots
  // that are not explained by a spiral/run-out length (zero-length step).
  for (let i = 0; i < knots.length - 1; i++) {
    const a = knots[i];
    const b = knots[i + 1];
    const ds = b.s - a.s;
    const dc = b.cantMm - a.cantMm;
    if (ds < 1e-4 && Math.abs(dc) > ABRUPT_EPS_MM) {
      add(
        "fail",
        "abrupt_delta",
        aln.name,
        `ΔC=${dc.toFixed(1)} mm over ${ds.toFixed(4)} m at ch ${a.s.toFixed(3)}`,
      );
    }
  }

  for (const h of cantHoldsFor(aln.name)) {
    const c0 = cantFromKnots(knots, h.s0);
    const c1 = cantFromKnots(knots, h.s1);
    if (Math.abs(c0 - h.cantMm) > ABRUPT_EPS_MM || Math.abs(c1 - h.cantMm) > ABRUPT_EPS_MM) {
      add(
        "fail",
        "hold_mismatch",
        aln.name,
        `hold ${h.s0}–${h.s1} expect ${h.cantMm}, got ${c0.toFixed(1)}–${c1.toFixed(1)}`,
      );
    } else {
      add(
        "info",
        "hold_ok",
        aln.name,
        `hold ${h.cantMm} mm @ ${h.s0}–${h.s1}`,
      );
    }
  }
  for (const r of cantRunoutsFor(aln.name)) {
    const c0 = cantFromKnots(knots, r.s0);
    const c1 = cantFromKnots(knots, r.s1);
    if (Math.abs(c0 - r.c0) > ABRUPT_EPS_MM || Math.abs(c1 - r.c1) > ABRUPT_EPS_MM) {
      add(
        "fail",
        "runout_mismatch",
        aln.name,
        `run-out ${r.s0}–${r.s1} expect ${r.c0}→${r.c1}, got ${c0.toFixed(1)}→${c1.toFixed(1)}`,
      );
    } else {
      add(
        "info",
        "runout_ok",
        aln.name,
        `run-out ${r.c0}→${r.c1} @ ${r.s0}–${r.s1}`,
      );
    }
  }
}

const fails = findings.filter((f) => f.severity === "fail");
const warns = findings.filter((f) => f.severity === "warn");
const infos = findings.filter((f) => f.severity === "info");

const lines = [];
lines.push("# Cant validation");
lines.push("");
lines.push(`Generated by \`scripts/validate_cant.mjs\`.`);
lines.push("");
lines.push(`| Severity | Count |`);
lines.push(`| --- | ---: |`);
lines.push(`| fail | ${fails.length} |`);
lines.push(`| warn | ${warns.length} |`);
lines.push(`| info | ${infos.length} |`);
lines.push("");

function section(title, list) {
  lines.push(`## ${title}`);
  lines.push("");
  if (!list.length) {
    lines.push("_(none)_");
    lines.push("");
    return;
  }
  for (const f of list) {
    lines.push(`- **${f.code}** \`${f.alignment}\`: ${f.detail}`);
  }
  lines.push("");
}

section("Fails", fails);
section("Warnings", warns.slice(0, 80));
if (warns.length > 80) lines.push(`… and ${warns.length - 80} more warnings`);
section("Info (sample)", infos.filter((f) => f.code === "hold_ok" || f.code === "runout_ok" || f.code === "ss_ok").slice(0, 40));

mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, "cant_validation.md");
writeFileSync(outPath, lines.join("\n"));
console.info(
  `[validate_cant] ${fails.length} fail, ${warns.length} warn → ${outPath}`,
);
if (fails.length) process.exitCode = 1;
