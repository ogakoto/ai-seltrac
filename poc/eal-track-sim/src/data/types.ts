/** Horizontal alignment control-point types from the spreadsheet export. */
export type PointType =
  | "POB"
  | "POE"
  | "TS"
  | "SC"
  | "CS"
  | "ST"
  | "PC"
  | "PT"
  | "SS"
  | "CC"
  | "EQNBK"
  | "EQNAHD";

export interface ControlPoint {
  type: PointType;
  /** Continuous chainage along the alignment (equation offsets applied). */
  chainage: number;
  /** Raw sheet chainage before equation remapping. */
  rawChainage?: number;
  chainagePrefix?: string;
  /** HK1980 Grid northing (m) */
  northing: number;
  /** HK1980 Grid easting (m) */
  easting: number;
  spiralLength?: number;
  /** Signed radius (m); negative = right-hand / CW in sheet convention. */
  radius?: number;
  /** Circle centre northing (m), when provided on PC/SC/CC. */
  circleNorthing?: number;
  /** Circle centre easting (m), when provided on PC/SC/CC. */
  circleEasting?: number;
  note?: string;
}

export interface NamedAlignment {
  name: string;
  points: ControlPoint[];
}
