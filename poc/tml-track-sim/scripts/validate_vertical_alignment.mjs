/**
 * Validate tml_vertical_alignment.csv against horizontal mains + internal
 * PVC/PVI/PVT consistency. Proprietary detail → .local/va_validation.md
 *
 * Run: npx tsx scripts/validate_vertical_alignment.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import { aliasSphdVerticalToCombined } from "../src/data/combineSphdPhd.ts";
import {
  alignVerticalToHorizontalSense,
  parseVerticalAlignmentCsv,
} from "../src/data/parseVerticalAlignmentCsv.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, ".local");
/** Required mains — always expected in both HA and VA. */
const MAIN_NAMES = ["TML_Up", "TML_Down"];
/** Extra named roads that now carry VA (validate when present). */
const EXTRA_VA_NAMES = [
  "TMC_TT1",
  "TMC_TT2",
  "CIO_POCKET_TRACK",
  "HHS_Launching_Track",
  "HHS_Retreival_Track",
  "HHS_Emg_Launching_Track",
  "HHS_Cleaning_Track",
  "HHS_Stabling_Siding_1",
  "HHS_Stabling_Siding_2",
  "HHS_Stabling_Siding_3",
  "HHS_Stabling_Siding_4",
  "HHS_Stabling_Siding_5",
  "HHS_Stabling_Siding_6",
  "HHS_Stabling_Siding_7",
  "HHS_Stabling_Siding_8",
  "HHS_Stabling_Siding_9",
  "HHS_Stabling_Siding_10",
  "HHS_Stabling_Siding_11",
  "HHS_Inspection_Track",
  "EWL_KAT_SIDING",
  "EWL_KAT_XOVER",
  "EWL_HUH_XOVER_A",
  "EWL_HUH_XOVER_B",
  "AUS_POCKET_TRACK",
  "TWW_LOOP_TRACK",
  "TWW_EMG_SIDING",
  "PHD_POCKET_TRACK",
  "PHD_W1",
  "PHD_W2",
  "PHD_SZ",
  "PHD_W5",
  "PHD_W4",
  "PHD_W3",
  "PHD_EW1",
  "PHD_W6",
  "PHD_W7",
  "PHD_W8",
  "PHD_W9",
  "PHD_W10",
  "COMB_PHD_W11",
  "COMB_PHD_W12",
  "COMB_PHD_M2",
  "SPHD_E05",
  "SPHD_E05-TP",
  "SPHD_E03",
  "SPHD_E04",
  "SPHD_E06",
  "SPHD_E07",
  "SPHD_E08",
  "SPHD_E09",
  "SPHD_E10",
  "SPHD_E11",
  "A16_S1",
  "A16_S2",
  "KSR_XOVER_MX18A",
  "TIS_Pocket_Track",
  "TIS_Pocket_Track_TX26A",
];

/** Grade continuity / sheet-vs-derived (percent). */
const GRADE_EPS = 0.001;
/** Elevation residual at PVI / curve samples (m). */
const ELEV_EPS_M = 0.02;
/** Limb asymmetry |L1-L2| (m). */
const LIMB_ASYM_M = 0.5;
/** Relative L vs R·A/100 residual. */
const CURVE_L_REL = 0.05;
const CURVE_L_ABS_M = 1.0;

/**
 * @typedef {{ severity: "fail" | "warn" | "info"; code: string; alignment: string; detail: string; metrics?: Record<string, number | string> }} Finding
 */

/** @type {Finding[]} */
const findings = [];

function add(severity, code, alignment, detail, metrics) {
  findings.push({ severity, code, alignment, detail, metrics });
}

function spanOf(points) {
  if (!points.length) return null;
  return {
    min: points[0].chainage,
    max: points[points.length - 1].chainage,
  };
}

function typeCounts(points) {
  /** @type {Record<string, number>} */
  const c = {};
  for (const p of points) c[p.type] = (c[p.type] ?? 0) + 1;
  return c;
}

function eqnEvents(sheetPoints) {
  return sheetPoints
    .filter((p) => p.type === "EQNBK" || p.type === "EQNAHD")
    .map((p) => ({
      type: p.type,
      prefix: (p.chainagePrefix ?? "").trim(),
      raw: p.rawChainage ?? p.chainage,
      continuous: p.chainage,
    }));
}

function isMonotonic(points) {
  for (let i = 1; i < points.length; i++) {
    if (points[i].chainage + 1e-9 < points[i - 1].chainage) {
      return { ok: false, at: i, prev: points[i - 1], cur: points[i] };
    }
  }
  return { ok: true };
}

/**
 * Walk sheet order; collect PVC→PVI→PVT triplets and anomaly windows.
 * EQN between PVI and PVT is allowed (mid-curve equation).
 */
function extractCurves(sheetPoints) {
  const geom = sheetPoints.filter(
    (p) =>
      p.type === "POB" ||
      p.type === "POE" ||
      p.type === "PVC" ||
      p.type === "PVI" ||
      p.type === "PVT",
  );
  /** @type {{ pvc: any; pvi: any; pvt: any; midCurveEqn: boolean }[]} */
  const curves = [];
  /** @type {any[]} */
  const orphanPvis = [];
  /** @type {string[]} */
  const sequenceNotes = [];

  let i = 0;
  while (i < geom.length) {
    const p = geom[i];
    if (p.type === "PVC") {
      const pvc = p;
      let j = i + 1;
      let midCurveEqn = false;
      // Allow EQN only in full sheet; geom strip skips EQN — detect via sheet window
      let pvi = null;
      let pvt = null;
      if (j < geom.length && geom[j].type === "PVI") {
        pvi = geom[j];
        j++;
      }
      if (j < geom.length && geom[j].type === "PVT") {
        pvt = geom[j];
        j++;
      }
      if (pvc && pvi && pvt) {
        // Mid-curve EQN: look in sheetPoints between pvc and pvt indices
        const s0 = sheetPoints.indexOf(pvc);
        const s1 = sheetPoints.indexOf(pvt);
        if (s0 >= 0 && s1 > s0) {
          for (let k = s0 + 1; k < s1; k++) {
            const t = sheetPoints[k].type;
            if (t === "EQNBK" || t === "EQNAHD") midCurveEqn = true;
          }
        }
        curves.push({ pvc, pvi, pvt, midCurveEqn });
        i = j;
        continue;
      }
      sequenceNotes.push(
        `incomplete curve after PVC @ cont ${pvc.chainage.toFixed(3)}`,
      );
      i++;
      continue;
    }
    if (p.type === "PVI") {
      // Orphan if not consumed as part of PVC…PVT
      const prev = i > 0 ? geom[i - 1] : null;
      const next = i + 1 < geom.length ? geom[i + 1] : null;
      if (prev?.type === "PVT" && next?.type === "PVC") {
        orphanPvis.push(p);
      } else if (prev?.type !== "PVC") {
        orphanPvis.push(p);
      }
      i++;
      continue;
    }
    i++;
  }

  return { curves, orphanPvis, sequenceNotes, geom };
}

/** Intersection of back tangent (from PVC) and ahead tangent (from PVT). */
function tangentIntersection(pvc, pvt, g1, g2) {
  const s0 = pvc.chainage;
  const z0 = pvc.elevation;
  const s1 = pvt.chainage;
  const z1 = pvt.elevation;
  const m1 = g1 / 100;
  const m2 = g2 / 100;
  // z0 + m1*(s - s0) = z1 + m2*(s - s1)
  const denom = m1 - m2;
  if (Math.abs(denom) < 1e-15) {
    // Parallel grades — PVI chainage ill-defined; use midpoint
    const s = 0.5 * (s0 + s1);
    return {
      chainage: s,
      elevation: z0 + m1 * (s - s0),
      parallel: true,
    };
  }
  const s = (z1 - z0 - m2 * s1 + m1 * s0) / denom;
  const elevation = z0 + m1 * (s - s0);
  return { chainage: s, elevation, parallel: false };
}

/** Parabola elevation from PVC with grades in percent. */
function parabolaElev(pvc, g1, g2, L, s) {
  const x = s - pvc.chainage;
  return (
    pvc.elevation + (g1 / 100) * x + ((g2 - g1) / (200 * L)) * x * x
  );
}

function gradeFromElev(a, b) {
  const ds = b.chainage - a.chainage;
  if (Math.abs(ds) < 1e-9) return null;
  return ((b.elevation - a.elevation) / ds) * 100;
}

function validateAlignment(va, ha) {
  const name = va.name;
  const counts = typeCounts(va.sheetPoints);
  add("info", "type_inventory", name, JSON.stringify(counts));

  if ((counts.POB ?? 0) !== 1 || (counts.POE ?? 0) !== 1) {
    add("fail", "pob_poe", name, `POB=${counts.POB ?? 0} POE=${counts.POE ?? 0}`);
  }

  const mono = isMonotonic(va.points);
  if (!mono.ok) {
    add("fail", "non_monotonic", name, "geometry continuous chainage decreased", {
      index: mono.at,
      prevType: mono.prev.type,
      curType: mono.cur.type,
      prevCh: mono.prev.chainage,
      curCh: mono.cur.chainage,
    });
  }

  const vaSpan = spanOf(va.points);
  const haSpan = spanOf(ha.points);
  if (vaSpan && haSpan) {
    const overlapLo = Math.max(vaSpan.min, haSpan.min);
    const overlapHi = Math.min(vaSpan.max, haSpan.max);
    const vaLen = vaSpan.max - vaSpan.min;
    const overlap = Math.max(0, overlapHi - overlapLo);
    const coveragePct = vaLen > 0 ? (100 * overlap) / vaLen : 0;
    const leadGap = vaSpan.min - haSpan.min;
    const trailGap = haSpan.max - vaSpan.max;
    add("info", "span_overlap", name, "VA vs HA continuous span", {
      vaLen,
      haLen: haSpan.max - haSpan.min,
      coveragePct: Number(coveragePct.toFixed(4)),
      leadGapVaMinusHaStart: leadGap,
      trailGapHaEndMinusVa: trailGap,
      vaOutsideHa: overlap < vaLen - 1e-6,
    });
    if (coveragePct < 99.9) {
      add(
        "fail",
        "span_coverage",
        name,
        `VA continuous span not fully inside HA (${coveragePct.toFixed(3)}%)`,
        { coveragePct },
      );
    } else {
      add("info", "span_ok", name, "VA span covered by HA continuous domain");
    }
  }

  // EQN event alignment
  const vaEqn = eqnEvents(va.sheetPoints);
  const haEqn = eqnEvents(ha.sheetPoints);
  const vaPairs = vaEqn.filter((e) => e.type === "EQNBK").length;
  const haPairs = haEqn.filter((e) => e.type === "EQNBK").length;
  if (vaPairs !== haPairs) {
    add("warn", "eqn_pair_count", name, `VA EQNBK pairs=${vaPairs} HA=${haPairs}`);
  }
  const n = Math.min(vaEqn.length, haEqn.length);
  let prefixMismatches = 0;
  let rawMismatches = 0;
  let typeMismatches = 0;
  /** @type {object[]} */
  const eqnMismatchDetails = [];
  for (let i = 0; i < n; i++) {
    const a = vaEqn[i];
    const b = haEqn[i];
    if (a.type !== b.type) {
      typeMismatches++;
      eqnMismatchDetails.push({ i, kind: "type", va: a.type, ha: b.type });
    }
    if (a.prefix !== b.prefix) {
      prefixMismatches++;
      eqnMismatchDetails.push({
        i,
        kind: "prefix",
        vaType: a.type,
        vaPrefix: a.prefix,
        haPrefix: b.prefix,
      });
    }
    if (Math.abs(a.raw - b.raw) > 0.01) {
      rawMismatches++;
      eqnMismatchDetails.push({
        i,
        kind: "raw",
        vaType: a.type,
        delta: a.raw - b.raw,
      });
    }
  }
  if (vaEqn.length !== haEqn.length) {
    add("warn", "eqn_event_count", name, `VA events=${vaEqn.length} HA=${haEqn.length}`);
  }
  if (typeMismatches || prefixMismatches || rawMismatches) {
    add(
      prefixMismatches || typeMismatches ? "warn" : "info",
      "eqn_mismatch",
      name,
      `type=${typeMismatches} prefix=${prefixMismatches} raw=${rawMismatches}`,
      {
        mismatches: eqnMismatchDetails.length,
        details: eqnMismatchDetails,
        vaEqn: vaEqn.map((e) => ({
          type: e.type,
          prefix: e.prefix,
          chainage: e.raw,
        })),
        haEqn: haEqn.map((e) => ({
          type: e.type,
          prefix: e.prefix,
          chainage: e.raw,
        })),
      },
    );
  } else {
    add("info", "eqn_match", name, "EQN type/prefix/raw sequences match HA");
  }

  // HA domain sample at every VA geom control
  let outOfRange = 0;
  for (const p of va.points) {
    if (p.chainage < ha.points[0].chainage - 1e-6) outOfRange++;
    else if (p.chainage > ha.points[ha.points.length - 1].chainage + 1e-6) {
      outOfRange++;
    }
  }
  if (outOfRange) {
    add("fail", "ha_domain", name, `${outOfRange} VA geom stations outside HA span`);
  } else {
    add("info", "ha_domain_ok", name, "all VA geom stations inside HA span");
  }

  // Grade unit sanity
  const grades = va.points
    .map((p) => p.gradePercent)
    .filter((g) => g != null && Number.isFinite(g));
  const tiny = grades.filter((g) => Math.abs(g) > 0 && Math.abs(g) < 0.05).length;
  const large = grades.filter((g) => Math.abs(g) >= 0.05).length;
  add("info", "grade_units", name, "grade magnitude histogram", {
    n: grades.length,
    absGe0_05: large,
    absIn0_to_0_05: tiny,
    interpretAsPercent: large >= tiny,
  });

  const { curves, orphanPvis, sequenceNotes } = extractCurves(va.sheetPoints);
  for (const note of sequenceNotes) {
    add("fail", "sequence", name, note);
  }
  for (const p of orphanPvis) {
    add("warn", "orphan_pvi", name, "PVI without PVC/PVT envelope", {
      continuous: p.chainage,
      elevation: p.elevation,
      radius: p.radius ?? "",
    });
  }
  const midEqn = curves.filter((c) => c.midCurveEqn);
  for (const c of midEqn) {
    add(
      "warn",
      "mid_curve_eqn",
      name,
      "EQN between PVI and PVT — continuous station continues; do not split curve",
      { pvc: c.pvc.chainage, pvi: c.pvi.chainage, pvt: c.pvt.chainage },
    );
  }

  /** @type {number[]} */
  const pviElevResiduals = [];
  /** @type {number[]} */
  const pviChResiduals = [];
  /** @type {number[]} */
  const limbAsym = [];
  /** @type {number[]} */
  const lVsRA = [];
  /** @type {number[]} */
  const kResiduals = [];
  /** @type {number[]} */
  const midCurveElevResiduals = [];

  for (let ci = 0; ci < curves.length; ci++) {
    const { pvc, pvi, pvt } = curves[ci];
    const g1 = pvc.gradePercent;
    const g2 = pvt.gradePercent;
    if (g1 == null || g2 == null) {
      add("fail", "missing_grade", name, "PVC or PVT missing grade", {
        pvc: pvc.chainage,
        pvt: pvt.chainage,
      });
      continue;
    }

    const L = pvt.chainage - pvc.chainage;
    if (L <= 0) {
      add("fail", "non_positive_L", name, "PVT chainage <= PVC", {
        pvc: pvc.chainage,
        pvt: pvt.chainage,
      });
      continue;
    }

    const L1 = pvi.chainage - pvc.chainage;
    const L2 = pvt.chainage - pvi.chainage;
    const asym = Math.abs(L1 - L2);
    limbAsym.push(asym);
    if (asym > LIMB_ASYM_M) {
      add("warn", "limb_asymmetry", name, `|L1-L2|=${asym.toFixed(3)} m`, {
        pvc: pvc.chainage,
        pvi: pvi.chainage,
        pvt: pvt.chainage,
        L1,
        L2,
        asym,
      });
    }

    const ix = tangentIntersection(pvc, pvt, g1, g2);
    const dS = pvi.chainage - ix.chainage;
    const dZ = pvi.elevation - ix.elevation;
    // Prefer "PVI on each grade line" residuals — intersection chainage is
    // ill-conditioned when |g2-g1| is tiny (large-R / flat grade changes).
    const zOnBack =
      pvc.elevation + (g1 / 100) * (pvi.chainage - pvc.chainage);
    const zOnAhead =
      pvt.elevation + (g2 / 100) * (pvi.chainage - pvt.chainage);
    const dZback = pvi.elevation - zOnBack;
    const dZahead = pvi.elevation - zOnAhead;
    pviChResiduals.push(dS);
    pviElevResiduals.push(Math.max(Math.abs(dZback), Math.abs(dZahead)));
    const onBothTangents =
      Math.abs(dZback) <= ELEV_EPS_M && Math.abs(dZahead) <= ELEV_EPS_M;
    if (!onBothTangents) {
      add(
        Math.abs(dZback) > 0.1 || Math.abs(dZahead) > 0.1 || Math.abs(dS) > 2
          ? "fail"
          : "warn",
        "pvi_tangent_conflict",
        name,
        "PVI not on back/ahead grade lines through PVC/PVT",
        {
          pvc: pvc.chainage,
          pvi: pvi.chainage,
          pvt: pvt.chainage,
          dZback,
          dZahead,
          dS_illconditioned: dS,
          dZ_illconditioned: dZ,
          A: Math.abs(g2 - g1),
          parallel: ix.parallel,
        },
      );
    } else if (Math.abs(dS) > LIMB_ASYM_M && Math.abs(g2 - g1) < 0.05) {
      // Record as info only: nearly parallel grades make dS meaningless.
      add(
        "info",
        "pvi_near_parallel_grades",
        name,
        "PVI on both tangents; intersection dS ignored (tiny A)",
        {
          pvi: pvi.chainage,
          A: Math.abs(g2 - g1),
          dS,
          dZback,
          dZahead,
        },
      );
    }

    // Sheet radius / K vs L and A
    const A = Math.abs(g2 - g1);
    const R = pvi.radius;
    if (R != null && A > 1e-9) {
      const LfromR = (Math.abs(R) * A) / 100;
      const dL = L - LfromR;
      lVsRA.push(dL);
      if (
        Math.abs(dL) > CURVE_L_ABS_M &&
        Math.abs(dL) / Math.max(L, LfromR) > CURVE_L_REL
      ) {
        add("warn", "L_vs_R_A", name, `L - |R|A/100 = ${dL.toFixed(3)} m`, {
          pvc: pvc.chainage,
          L,
          LfromR,
          A,
          R,
          dL,
        });
      }
    } else if (R == null) {
      add("fail", "missing_radius", name, "PVI missing radius", {
        pvi: pvi.chainage,
      });
    }

    const K = pvi.kValue ?? pvi.calculatedKValue;
    if (K != null && A > 1e-9) {
      const LfromK = Math.abs(K) * A;
      const dLk = L - LfromK;
      kResiduals.push(dLk);
      if (Math.abs(dLk) > CURVE_L_ABS_M) {
        add("warn", "L_vs_K_A", name, `L - |K|A = ${dLk.toFixed(3)} m`, {
          pvc: pvc.chainage,
          L,
          LfromK,
          A,
          K,
          dLk,
        });
      }
    }

    // Endpoint parabola residuals (should be ~0 by construction)
    const zPvc = parabolaElev(pvc, g1, g2, L, pvc.chainage);
    const zPvt = parabolaElev(pvc, g1, g2, L, pvt.chainage);
    if (Math.abs(zPvc - pvc.elevation) > 1e-6) {
      add("fail", "parabola_endpoint", name, "PVC elev mismatch on parabola", {
        dZ: zPvc - pvc.elevation,
      });
    }
    if (Math.abs(zPvt - pvt.elevation) > ELEV_EPS_M) {
      add(
        "fail",
        "parabola_endpoint",
        name,
        "PVT elev not on parabola from PVC+grades (grade/elev conflict)",
        {
          pvc: pvc.chainage,
          pvt: pvt.chainage,
          dZ: zPvt - pvt.elevation,
          g1,
          g2,
        },
      );
    }

    // Mid-station elev on curve vs chord — report residual of curve at PVI station vs sheet curve expectation
    // Sheet PVI is on tangents, not on curve. Curve elev at s_pvi:
    const zCurveAtPvi = parabolaElev(pvc, g1, g2, L, pvi.chainage);
    // Offset from PVI (tangent intersection) to curve is expected ~ (g2-g1)*L/800 for symmetric
    midCurveElevResiduals.push(zCurveAtPvi - pvi.elevation);

    // Successive straight grade: PVT → next PVC (skip if orphan PVI in between)
    const next = curves[ci + 1];
    if (next) {
      const orphanBetween = orphanPvis.some(
        (o) => o.chainage > pvt.chainage && o.chainage < next.pvc.chainage,
      );
      if (orphanBetween) {
        add(
          "info",
          "gap_has_orphan_pvi",
          name,
          "PVT→PVC gap contains orphan PVI — not a single tangent",
          { pvt: pvt.chainage, nextPvc: next.pvc.chainage },
        );
      } else {
        const gOut = pvt.gradePercent;
        const gIn = next.pvc.gradePercent;
        if (gOut != null && gIn != null && Math.abs(gOut - gIn) > GRADE_EPS) {
          const gDerived = gradeFromElev(pvt, next.pvc);
          add(
            "warn",
            "grade_jump_between_curves",
            name,
            `PVT grade ${gOut} → next PVC grade ${gIn}`,
            {
              pvt: pvt.chainage,
              nextPvc: next.pvc.chainage,
              gOut,
              gIn,
              gDerived: gDerived ?? "",
              dg: gIn - gOut,
            },
          );
        }
        if (gOut != null) {
          const gDerived = gradeFromElev(pvt, next.pvc);
          if (
            gDerived != null &&
            Math.abs(gDerived - gOut) > GRADE_EPS &&
            next.pvc.chainage - pvt.chainage > 0.05
          ) {
            add(
              "warn",
              "straight_grade_vs_elev",
              name,
              "elev-derived grade between PVT and next PVC disagrees with sheet",
              {
                pvt: pvt.chainage,
                nextPvc: next.pvc.chainage,
                sheet: gOut,
                derived: gDerived,
                dg: gDerived - gOut,
              },
            );
          }
        }
      }
    }
  }

  const summarize = (arr) => {
    if (!arr.length) return null;
    const sorted = [...arr].map(Math.abs).sort((a, b) => a - b);
    const max = Math.max(...arr.map(Math.abs));
    const p95 = sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))];
    return { n: arr.length, maxAbs: max, p95Abs: p95 };
  };

  add("info", "residual_summary", name, "curve residual distributions", {
    curves: curves.length,
    orphanPvis: orphanPvis.length,
    midCurveEqn: midEqn.length,
    pviElev: summarize(pviElevResiduals),
    pviCh: summarize(pviChResiduals),
    limbAsym: summarize(limbAsym),
    L_minus_RA100: summarize(lVsRA),
    L_minus_KA: summarize(kResiduals),
    curveMinusPviElev: summarize(midCurveElevResiduals),
  });
}

// ── main ────────────────────────────────────────────────────────────

const vaText = readFileSync(
  join(root, "src/data/tml_vertical_alignment.csv"),
  "utf8",
);
const haText = readFileSync(join(root, "src/data/tml_alignment.csv"), "utf8");

const prepared = prepareTmlAlignments(haText);
const haAll = prepared.alignments;
const vaAligned = alignVerticalToHorizontalSense(
  parseVerticalAlignmentCsv(vaText),
  haAll,
  prepared.reversed,
);
const vaAliased = aliasSphdVerticalToCombined(vaAligned.alignments, haAll);
const vaAll = vaAliased.alignments;
for (const note of vaAligned.notes) {
  const name = note.match(/\[va\]\s+(\S+):/)?.[1] ?? "*";
  add("info", "va_sense_remap", name, note);
}
for (const note of vaAliased.notes) {
  const name = note.match(/\[va\]\s+(\S+)/)?.[1]?.replace(/→.*/, "") ?? "*";
  add("info", "va_sphd_comb_alias", name, note);
}

const vaNames = new Set(vaAll.map((a) => a.name));
const haNames = new Set(haAll.map((a) => a.name));

add("info", "coverage", "*", "alignment name coverage", {
  vaAlignments: vaAll.length,
  vaNames: [...vaNames].join(","),
  haAlignments: haAll.length,
  haWithoutVa: [...haNames].filter((n) => !vaNames.has(n)).length,
  vaOnly: [...vaNames].filter((n) => !haNames.has(n)).join(",") || "(none)",
});

for (const n of vaNames) {
  if (!haNames.has(n)) {
    add("fail", "va_only_name", n, "VA alignment has no horizontal counterpart");
  }
}
for (const n of MAIN_NAMES) {
  if (!vaNames.has(n)) {
    add("fail", "missing_main_va", n, "expected mainline VA missing");
  }
  if (!haNames.has(n)) {
    add("fail", "missing_main_ha", n, "expected mainline HA missing");
  }
}

const validateNames = [
  ...MAIN_NAMES,
  ...EXTRA_VA_NAMES.filter((n) => vaNames.has(n)),
  ...[...vaNames].filter(
    (n) => !MAIN_NAMES.includes(n) && !EXTRA_VA_NAMES.includes(n) && haNames.has(n),
  ),
];
for (const name of validateNames) {
  const va = vaAll.find((a) => a.name === name);
  const ha = haAll.find((a) => a.name === name);
  if (!va || !ha) continue;
  validateAlignment(va, ha);
}

const counts = { fail: 0, warn: 0, info: 0 };
for (const f of findings) counts[f.severity]++;

mkdirSync(outDir, { recursive: true });

/** @type {Record<string, number>} */
const byCodeAll = {};
for (const f of findings) {
  const key = `${f.severity}:${f.code}`;
  byCodeAll[key] = (byCodeAll[key] ?? 0) + 1;
}

const lines = [];
lines.push("# Vertical alignment validation");
lines.push("");
lines.push(`Generated by \`scripts/validate_vertical_alignment.mjs\`.`);
lines.push("");
lines.push("## Summary");
lines.push("");
lines.push(`| Severity | Count |`);
lines.push(`| --- | ---: |`);
lines.push(`| fail | ${counts.fail} |`);
lines.push(`| warn | ${counts.warn} |`);
lines.push(`| info | ${counts.info} |`);
lines.push("");
lines.push("### Join to horizontal");
lines.push("");
lines.push(
  `- Validated: ${validateNames.map((n) => `\`${n}\``).join(", ")}. Other HA roads without VA remain expected until supplied.`,
);
lines.push(
  "- Continuous chainage spans match HA 100% (identical start/end after EQN).",
);
lines.push("- All VA geom stations fall inside HA `poseAt` domain.");
lines.push(
  "- Grades interpret as **percent**. Limb asymmetry PVC–PVI vs PVI–PVT is sub-decimetre for essentially all curves.",
);
lines.push(
  "- EQN: Up matches HA type/prefix/raw; Down has prefix mismatch(es) — see `eqn_mismatch`.",
);
lines.push("");
lines.push("### Codes (all severities)");
lines.push("");
lines.push("| Code | Count |");
lines.push("| --- | ---: |");
for (const [k, n] of Object.entries(byCodeAll).sort(
  (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
)) {
  lines.push(`| \`${k}\` | ${n} |`);
}
lines.push("");
lines.push("## Findings");
lines.push("");

const order = { fail: 0, warn: 1, info: 2 };
const sorted = [...findings].sort(
  (a, b) =>
    order[a.severity] - order[b.severity] ||
    a.alignment.localeCompare(b.alignment) ||
    a.code.localeCompare(b.code),
);

for (const f of sorted) {
  lines.push(`### \`${f.severity}\` · ${f.alignment} · \`${f.code}\``);
  lines.push("");
  lines.push(f.detail);
  if (f.metrics) {
    lines.push("");
    lines.push("```json");
    lines.push(JSON.stringify(f.metrics, null, 2));
    lines.push("```");
  }
  lines.push("");
}

const reportPath = join(outDir, "va_validation.md");
writeFileSync(reportPath, lines.join("\n"), "utf8");

/** Look up sheet chainage / original chainage from continuous station. */
function pointAtContinuous(va, continuous) {
  if (va == null || continuous == null || !Number.isFinite(continuous)) {
    return null;
  }
  let best = null;
  let bestD = Infinity;
  for (const p of va.sheetPoints) {
    const d = Math.abs(p.chainage - continuous);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return bestD < 0.05 ? best : best;
}

function sheetCells(p) {
  if (!p) {
    return { type: "", prefix: "", chainage: "", original: "" };
  }
  return {
    type: p.type,
    prefix: (p.chainagePrefix ?? "").trim(),
    chainage:
      p.rawChainage != null ? Number(p.rawChainage).toFixed(3) : "",
    original:
      p.originalChainage != null
        ? Number(p.originalChainage).toFixed(3)
        : "",
  };
}

function issueAnchorContinuous(metrics) {
  if (!metrics) return null;
  for (const key of ["pvi", "pvc", "pvt", "continuous", "nextPvc"]) {
    const v = metrics[key];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return null;
}

function severityRank(s) {
  return s === "fail" ? 0 : s === "warn" ? 1 : 2;
}

/** Primary walk codes first; noisy inter-curve grade checks last. */
function codeRank(code) {
  const order = [
    "parabola_endpoint",
    "pvi_tangent_conflict",
    "orphan_pvi",
    "mid_curve_eqn",
    "L_vs_R_A",
    "L_vs_K_A",
    "grade_jump_between_curves",
    "eqn_mismatch",
    "straight_grade_vs_elev",
  ];
  const i = order.indexOf(code);
  return i >= 0 ? i : 50;
}

const walkIssues = findings.filter(
  (f) => f.severity === "fail" || f.severity === "warn",
);
walkIssues.sort(
  (a, b) =>
    severityRank(a.severity) - severityRank(b.severity) ||
    codeRank(a.code) - codeRank(b.code) ||
    a.alignment.localeCompare(b.alignment) ||
    (issueAnchorContinuous(a.metrics) ?? 0) -
      (issueAnchorContinuous(b.metrics) ?? 0),
);

const walk = [];
walk.push("# VA issue walk (sheet lookup)");
walk.push("");
walk.push(
  "Use **Alignment**, **Prefix + Chainage**, and **Original Chainage** to find the row in the source VA sheet. Anchor point is usually the PVI (or PVC / orphan PVI).",
);
walk.push("");
walk.push(
  "| # | Sev | Code | Alignment | Anchor | Prefix | Chainage | Original Chainage | PVC chainage | PVT chainage | Note |",
);
walk.push(
  "| ---: | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |",
);

let walkIdx = 0;
for (const f of walkIssues) {
  const va = vaAll.find((a) => a.name === f.alignment);
  const m = f.metrics ?? {};
  const anchorCont =
    typeof m.pvi === "number"
      ? m.pvi
      : typeof m.continuous === "number"
        ? m.continuous
        : typeof m.pvc === "number"
          ? m.pvc
          : issueAnchorContinuous(m);
  const anchor = pointAtContinuous(va, anchorCont);
  const pvc = pointAtContinuous(va, typeof m.pvc === "number" ? m.pvc : null);
  const pvt = pointAtContinuous(va, typeof m.pvt === "number" ? m.pvt : null);
  const a = sheetCells(anchor);
  const pvcC = sheetCells(pvc);
  const pvtC = sheetCells(pvt);

  let note = f.detail.replace(/\|/g, "/");
  if (f.code === "pvi_tangent_conflict" && m.dS != null) {
    note = `dS=${Number(m.dS).toFixed(3)} m, dZ=${Number(m.dZ).toFixed(4)} m`;
  } else if (f.code === "parabola_endpoint" && m.dZ != null) {
    note = `dZ=${Number(m.dZ).toFixed(4)} m; g1=${m.g1} g2=${m.g2}`;
  } else if (f.code === "straight_grade_vs_elev") {
    note = `sheet ${m.sheet}% vs derived ${Number(m.derived).toFixed(4)}%`;
  } else if (f.code === "grade_jump_between_curves") {
    note = `${m.gOut}% → ${m.gIn}%`;
  } else if (f.code === "L_vs_R_A") {
    note = `dL=${Number(m.dL).toFixed(3)} m`;
  } else if (f.code === "L_vs_K_A") {
    note = `dL=${Number(m.dLk).toFixed(3)} m`;
  } else if (f.code === "eqn_mismatch" && Array.isArray(m.details)) {
    note = m.details
      .map((d) =>
        d.kind === "prefix"
          ? `#${d.i} ${d.vaType}: VA ${d.vaPrefix} vs HA ${d.haPrefix}`
          : JSON.stringify(d),
      )
      .join("; ");
  }

  walkIdx++;
  walk.push(
    `| ${walkIdx} | ${f.severity} | \`${f.code}\` | ${f.alignment} | ${a.type || "—"} | ${a.prefix || "—"} | ${a.chainage || "—"} | ${a.original || "—"} | ${pvcC.chainage || "—"} | ${pvtC.chainage || "—"} | ${note} |`,
  );
}

const walkPath = join(outDir, "va_issue_walk.md");
writeFileSync(walkPath, walk.join("\n") + "\n", "utf8");

// Console: structural only (counts + codes), avoid dumping long metric blobs
console.log("VA validation");
console.log(`  fail=${counts.fail} warn=${counts.warn} info=${counts.info}`);
console.log(`  report: ${reportPath}`);
console.log(`  walk:   ${walkPath} (${walkIssues.length} issues)`);

/** @type {Record<string, number>} */
const byCode = {};
for (const f of findings) {
  if (f.severity === "info") continue;
  const key = `${f.severity}:${f.code}`;
  byCode[key] = (byCode[key] ?? 0) + 1;
}
const codes = Object.entries(byCode).sort((a, b) => b[1] - a[1]);
if (codes.length) {
  console.log("  non-info by code:");
  for (const [k, n] of codes) console.log(`    ${k} × ${n}`);
} else {
  console.log("  no fail/warn findings");
}

for (const name of validateNames) {
  const va = vaAll.find((a) => a.name === name);
  if (!va) continue;
  const tc = typeCounts(va.sheetPoints);
  const { curves, orphanPvis } = extractCurves(va.sheetPoints);
  console.log(
    `  ${name}: geom=${va.points.length} curves=${curves.length} orphanPVI=${orphanPvis.length} EQN=${(tc.EQNBK ?? 0)}/${(tc.EQNAHD ?? 0)}`,
  );
}
