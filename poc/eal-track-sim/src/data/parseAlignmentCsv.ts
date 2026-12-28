import type { ControlPoint, NamedAlignment, PointType } from "./types";

const GEOM_TYPES = new Set<PointType>([
  "POB",
  "POE",
  "TS",
  "SC",
  "CS",
  "ST",
  "PC",
  "PT",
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
  circleNorthing?: number;
  circleEasting?: number;
}

/**
 * Parse the test_alignment-style CSV into named alignments.
 * EQNBK/EQNAHD remap later points onto a continuous chainage so the
 * geometry kernel can treat the mainline as one monotonic stationing.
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
  // Sheet: Circle Center Y = northing, Circle Center X = easting
  const iCy = idx(["circle center y"]);
  const iCx = idx(["circle center x"]);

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
      circleNorthing: iCy >= 0 ? parseNum(cols[iCy]) : undefined,
      circleEasting: iCx >= 0 ? parseNum(cols[iCx]) : undefined,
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

    for (const row of rows) {
      if (row.type === "EQNBK") {
        pendingEqnBack = row.chainage;
        continue;
      }
      if (row.type === "EQNAHD") {
        if (pendingEqnBack != null) {
          offset += pendingEqnBack - row.chainage;
          pendingEqnBack = null;
        }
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
      if (row.spiralLength != null) pt.spiralLength = row.spiralLength;
      if (row.radius != null && row.radius !== 0) pt.radius = row.radius;
      if (row.circleNorthing != null && row.circleEasting != null) {
        pt.circleNorthing = row.circleNorthing;
        pt.circleEasting = row.circleEasting;
      }
      points.push(pt);
    }

    if (points.length >= 2) {
      alignments.push({ name, points });
    }
  }

  return alignments;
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
