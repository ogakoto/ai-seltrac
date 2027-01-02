import type { ControlPoint, NamedAlignment, PointType } from "./types";
import { omitLegacyAlignments } from "./omitLegacyAlignments";
import { applySheetCorrections } from "./sheetCorrections";

const GEOM_TYPES = new Set<PointType>([
  "POB",
  "POE",
  "TS",
  "SC",
  "CS",
  "ST",
  "PC",
  "PT",
  "PI",
  "SS",
  "CC",
]);

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

function parseNum(raw: string | undefined): number | undefined {
  if (raw == null) return undefined;
  const t = raw.trim();
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

function isPointType(s: string): s is PointType {
  return (
    s === "POB" ||
    s === "POE" ||
    s === "TS" ||
    s === "SC" ||
    s === "CS" ||
    s === "ST" ||
    s === "PC" ||
    s === "PT" ||
    s === "PI" ||
    s === "SS" ||
    s === "CC" ||
    s === "EQNBK" ||
    s === "EQNAHD"
  );
}

interface RawRow {
  name: string;
  type: PointType;
  prefix: string;
  chainage: number;
  northing?: number;
  easting?: number;
  spiralLength?: number;
  radius?: number;
  /** Applied cant mm (unsigned); sheet blank → undefined. */
  cantMm?: number;
  circleNorthing?: number;
  circleEasting?: number;
  tangentNorthing1?: number;
  tangentEasting1?: number;
  tangentNorthing2?: number;
  tangentEasting2?: number;
}

function fillGeomFields(pt: ControlPoint, row: RawRow): void {
  if (row.spiralLength != null) pt.spiralLength = row.spiralLength;
  if (row.radius != null && row.radius !== 0) pt.radius = row.radius;
  if (row.cantMm != null && Number.isFinite(row.cantMm)) {
    pt.cantMm = Math.abs(row.cantMm);
  }
  if (row.circleNorthing != null && row.circleEasting != null) {
    pt.circleNorthing = row.circleNorthing;
    pt.circleEasting = row.circleEasting;
  }
  if (row.tangentNorthing1 != null && row.tangentEasting1 != null) {
    pt.tangentNorthing1 = row.tangentNorthing1;
    pt.tangentEasting1 = row.tangentEasting1;
  }
  if (row.tangentNorthing2 != null && row.tangentEasting2 != null) {
    pt.tangentNorthing2 = row.tangentNorthing2;
    pt.tangentEasting2 = row.tangentEasting2;
  }
}

/**
 * Parse the test_alignment-style CSV into named alignments.
 * EQNBK/EQNAHD remap later points onto a continuous chainage so the
 * geometry kernel can treat the mainline as one monotonic stationing.
 * EQN rows are kept on `sheetPoints` for raw-chainage display.
 * MOS-legacy / never-built names in `omitLegacyAlignments` are dropped.
 */
export function parseAlignmentCsv(text: string): NamedAlignment[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  if (lines.length < 2) return [];

  const header = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const idx = (names: string[]): number => {
    for (const n of names) {
      const i = header.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };

  const iName = idx(["alignment name"]);
  const iType = idx(["point type"]);
  const iPrefix = idx(["chainage prefix"]);
  const iCh = idx(["chainage"]);
  const iN = idx(["northing"]);
  const iE = idx(["easting"]);
  const iSpiral = idx(["sprial length", "spiral length"]);
  const iRadius = idx(["radius"]);
  const iCant = idx(["cant"]);
  const iCy = idx(["circle center y"]);
  const iCx = idx(["circle center x"]);
  const iTn1 = idx(["tangent northing 1"]);
  const iTe1 = idx(["tangent easting 1"]);
  const iTn2 = idx(["tangent northing 2"]);
  const iTe2 = idx(["tangent easting 2"]);

  if (iName < 0 || iType < 0 || iCh < 0 || iN < 0 || iE < 0) {
    throw new Error("Alignment CSV missing required columns");
  }

  const byName = new Map<string, RawRow[]>();

  for (let li = 1; li < lines.length; li++) {
    const cols = splitCsvLine(lines[li]);
    const name = (cols[iName] ?? "").trim();
    const typeRaw = (cols[iType] ?? "").trim().toUpperCase();
    if (!name || !isPointType(typeRaw)) continue;

    const chainage = parseNum(cols[iCh]);
    if (chainage == null) continue;

    const row: RawRow = {
      name,
      type: typeRaw,
      prefix: iPrefix >= 0 ? (cols[iPrefix] ?? "").trim() : "",
      chainage,
      northing: parseNum(cols[iN]),
      easting: parseNum(cols[iE]),
      spiralLength: iSpiral >= 0 ? parseNum(cols[iSpiral]) : undefined,
      radius: iRadius >= 0 ? parseNum(cols[iRadius]) : undefined,
      cantMm: iCant >= 0 ? parseNum(cols[iCant]) : undefined,
      circleNorthing: iCy >= 0 ? parseNum(cols[iCy]) : undefined,
      circleEasting: iCx >= 0 ? parseNum(cols[iCx]) : undefined,
      tangentNorthing1: iTn1 >= 0 ? parseNum(cols[iTn1]) : undefined,
      tangentEasting1: iTe1 >= 0 ? parseNum(cols[iTe1]) : undefined,
      tangentNorthing2: iTn2 >= 0 ? parseNum(cols[iTn2]) : undefined,
      tangentEasting2: iTe2 >= 0 ? parseNum(cols[iTe2]) : undefined,
    };

    const list = byName.get(name) ?? [];
    list.push(row);
    byName.set(name, list);
  }

  const alignments: NamedAlignment[] = [];

  for (const [name, rows] of byName) {
    let offset = 0;
    let pendingEqnBack: number | null = null;
    const points: ControlPoint[] = [];
    const sheetPoints: ControlPoint[] = [];

    for (const row of rows) {
      if (row.type === "EQNBK") {
        pendingEqnBack = row.chainage;
        sheetPoints.push({
          type: "EQNBK",
          chainage: row.chainage + offset,
          rawChainage: row.chainage,
          chainagePrefix: row.prefix || undefined,
          northing: row.northing,
          easting: row.easting,
        });
        continue;
      }
      if (row.type === "EQNAHD") {
        const contBefore = pendingEqnBack != null ? pendingEqnBack + offset : row.chainage + offset;
        if (pendingEqnBack != null) {
          offset += pendingEqnBack - row.chainage;
          pendingEqnBack = null;
        }
        sheetPoints.push({
          type: "EQNAHD",
          chainage: contBefore,
          rawChainage: row.chainage,
          chainagePrefix: row.prefix || undefined,
          northing: row.northing,
          easting: row.easting,
        });
        continue;
      }

      if (!GEOM_TYPES.has(row.type)) continue;
      if (row.northing == null || row.easting == null) continue;

      const pt: ControlPoint = {
        type: row.type,
        chainage: row.chainage + offset,
        rawChainage: row.chainage,
        chainagePrefix: row.prefix || undefined,
        northing: row.northing,
        easting: row.easting,
      };
      fillGeomFields(pt, row);
      points.push(pt);
      sheetPoints.push({ ...pt });
    }

    if (points.length >= 2) {
      alignments.push({ name, points, sheetPoints });
    }
  }

  const kept = omitLegacyAlignments(alignments);
  return applySheetCorrections(kept).alignments;
}

export function requireAlignment(
  alignments: NamedAlignment[],
  name: string,
): NamedAlignment {
  const found = alignments.find((a) => a.name === name);
  if (!found) {
    const available = alignments.map((a) => a.name).join(", ") || "(none)";
    throw new Error(`Alignment "${name}" not found. Available: ${available}`);
  }
  return found;
}

/** Format sheet chainage as `PREFIX value` (or bare value). */
export function formatRawChainage(
  prefix: string | undefined,
  raw: number,
  digits = 2,
): string {
  const v = raw.toFixed(digits);
  const p = (prefix ?? "").trim();
  return p ? `${p} ${v}` : v;
}

/**
 * Display chainage at a continuous station: internal metres, or sheet
 * prefix + raw reconstructed from the last geom point's EQN offset.
 */
export function formatChainageAt(
  aln: NamedAlignment | undefined,
  continuous: number,
  mode: "internal" | "raw",
  digits = 2,
): string {
  if (mode === "internal" || !aln || aln.points.length === 0) {
    return `${continuous.toFixed(digits)} m`;
  }
  let best = aln.points[0];
  for (const p of aln.points) {
    if (p.chainage <= continuous + 1e-9) best = p;
    else break;
  }
  const rawBase = best.rawChainage ?? best.chainage;
  const offset = best.chainage - rawBase;
  const raw = continuous - offset;
  return formatRawChainage(best.chainagePrefix, raw, digits);
}
