import type {
  NamedVerticalAlignment,
  VerticalControlPoint,
  VerticalPointType,
} from "./verticalTypes";

const GEOM_TYPES = new Set<VerticalPointType>([
  "POB",
  "POE",
  "PVC",
  "PVI",
  "PVT",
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

function isVerticalPointType(s: string): s is VerticalPointType {
  return (
    s === "POB" ||
    s === "POE" ||
    s === "PVC" ||
    s === "PVI" ||
    s === "PVT" ||
    s === "EQNBK" ||
    s === "EQNAHD"
  );
}

interface RawRow {
  name: string;
  type: VerticalPointType;
  prefix: string;
  chainage: number;
  originalChainage?: number;
  elevation?: number;
  gradePercent?: number;
  kValue?: number;
  calculatedKValue?: number;
  radius?: number;
}

/**
 * Parse vertical-alignment CSV into named alignments.
 * EQNBK/EQNAHD use the same continuous-chainage offset model as the
 * horizontal parser so VA stations join HA by continuous metres.
 */
export function parseVerticalAlignmentCsv(text: string): NamedVerticalAlignment[] {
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
  const iOrig = idx(["original chainage"]);
  const iElev = idx(["elevation"]);
  const iGrade = idx(["grade"]);
  const iK = idx(["k-value"]);
  const iCalcK = idx(["calculated k-value"]);
  const iRadius = idx(["radius"]);

  if (iName < 0 || iType < 0 || iCh < 0 || iElev < 0) {
    throw new Error("Vertical alignment CSV missing required columns");
  }

  const byName = new Map<string, RawRow[]>();

  for (let li = 1; li < lines.length; li++) {
    const cols = splitCsvLine(lines[li]);
    const name = (cols[iName] ?? "").trim();
    const typeRaw = (cols[iType] ?? "").trim().toUpperCase();
    if (!name || !isVerticalPointType(typeRaw)) continue;

    const chainage = parseNum(cols[iCh]);
    if (chainage == null) continue;

    const row: RawRow = {
      name,
      type: typeRaw,
      prefix: iPrefix >= 0 ? (cols[iPrefix] ?? "").trim() : "",
      chainage,
      originalChainage: iOrig >= 0 ? parseNum(cols[iOrig]) : undefined,
      elevation: parseNum(cols[iElev]),
      gradePercent: iGrade >= 0 ? parseNum(cols[iGrade]) : undefined,
      kValue: iK >= 0 ? parseNum(cols[iK]) : undefined,
      calculatedKValue: iCalcK >= 0 ? parseNum(cols[iCalcK]) : undefined,
      radius: iRadius >= 0 ? parseNum(cols[iRadius]) : undefined,
    };

    const list = byName.get(name) ?? [];
    list.push(row);
    byName.set(name, list);
  }

  const alignments: NamedVerticalAlignment[] = [];

  for (const [name, rows] of byName) {
    let offset = 0;
    let pendingEqnBack: number | null = null;
    const points: VerticalControlPoint[] = [];
    const sheetPoints: VerticalControlPoint[] = [];

    for (const row of rows) {
      if (row.type === "EQNBK") {
        pendingEqnBack = row.chainage;
        sheetPoints.push({
          type: "EQNBK",
          chainage: row.chainage + offset,
          rawChainage: row.chainage,
          originalChainage: row.originalChainage,
          chainagePrefix: row.prefix || undefined,
        });
        continue;
      }
      if (row.type === "EQNAHD") {
        const contBefore =
          pendingEqnBack != null
            ? pendingEqnBack + offset
            : row.chainage + offset;
        if (pendingEqnBack != null) {
          offset += pendingEqnBack - row.chainage;
          pendingEqnBack = null;
        }
        sheetPoints.push({
          type: "EQNAHD",
          chainage: contBefore,
          rawChainage: row.chainage,
          originalChainage: row.originalChainage,
          chainagePrefix: row.prefix || undefined,
        });
        continue;
      }

      if (!GEOM_TYPES.has(row.type)) continue;
      if (row.elevation == null) continue;

      const pt: VerticalControlPoint = {
        type: row.type,
        chainage: row.chainage + offset,
        rawChainage: row.chainage,
        originalChainage: row.originalChainage,
        chainagePrefix: row.prefix || undefined,
        elevation: row.elevation,
      };
      if (row.gradePercent != null) pt.gradePercent = row.gradePercent;
      if (row.kValue != null) pt.kValue = row.kValue;
      if (row.calculatedKValue != null) {
        pt.calculatedKValue = row.calculatedKValue;
      }
      if (row.radius != null && row.radius !== 0) pt.radius = row.radius;

      points.push(pt);
      sheetPoints.push({ ...pt });
    }

    if (points.length >= 2) {
      alignments.push({ name, points, sheetPoints });
    }
  }

  return alignments;
}

export function requireVerticalAlignment(
  alignments: NamedVerticalAlignment[],
  name: string,
): NamedVerticalAlignment {
  const found = alignments.find((a) => a.name === name);
  if (!found) {
    const available = alignments.map((a) => a.name).join(", ") || "(none)";
    throw new Error(
      `Vertical alignment "${name}" not found. Available: ${available}`,
    );
  }
  return found;
}
