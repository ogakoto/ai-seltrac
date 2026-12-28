/** Digitized from the EAL_Down_HUH alignment spreadsheet sample. */
export type PointType =
  | "POB"
  | "POE"
  | "TS"
  | "SC"
  | "CS"
  | "ST"
  | "PC"
  | "PT";

export interface ControlPoint {
  type: PointType;
  chainage: number;
  /** HK1980 Grid northing (m) */
  northing: number;
  /** HK1980 Grid easting (m) */
  easting: number;
  spiralLength?: number;
  radius?: number;
  note?: string;
}

/**
 * PC N/E were corrected so ST→PC is a straight of length Δchainage along the
 * ST arrival heading. Spreadsheet OCR read PC northing as 818561.0579; the
 * tangent continuation lands near 818566.60 / 836773.80, which also makes the
 * PC→PT chord match R=250 and chainage to the following TS.
 */
export const EAL_DOWN_HUH: {
  name: string;
  points: ControlPoint[];
} = {
  name: "EAL_Down_HUH",
  points: [
    {
      type: "POB",
      chainage: 35.363,
      northing: 818040.753461,
      easting: 836733.843272,
    },
    {
      type: "TS",
      chainage: 364.2434854,
      northing: 818368.141699,
      easting: 836765.137286,
      spiralLength: 25,
    },
    {
      type: "SC",
      chainage: 389.2434854,
      northing: 818393.040047,
      easting: 836767.386441,
      radius: 800,
    },
    {
      type: "CS",
      chainage: 419.1213172,
      northing: 818422.860578,
      easting: 836769.207714,
      spiralLength: 25,
    },
    {
      type: "ST",
      chainage: 444.1213172,
      northing: 818447.847581,
      easting: 836770.005278,
    },
    {
      type: "PC",
      chainage: 562.936,
      northing: 818566.602,
      easting: 836773.795,
      radius: 250,
      note: "N/E adjusted for ST→PC tangent continuity",
    },
    {
      type: "PT",
      chainage: 589.1032795,
      northing: 818592.7307,
      easting: 836772.4742,
      radius: 250,
      note: "Chainage taken from coincident following TS (blank in sheet)",
    },
    {
      type: "TS",
      chainage: 589.1032795,
      northing: 818592.745231,
      easting: 836772.473103,
      spiralLength: 16,
    },
    {
      type: "SC",
      chainage: 605.1032795,
      northing: 818608.686059,
      easting: 836771.109309,
      radius: 220,
    },
    {
      type: "CS",
      chainage: 703.4206535,
      northing: 818700.830008,
      easting: 836739.234734,
      spiralLength: 35,
    },
    {
      type: "ST",
      chainage: 738.4206535,
      northing: 818729.519298,
      easting: 836719.203862,
    },
    {
      type: "POE",
      chainage: 739.1725319,
      northing: 818730.124154,
      easting: 836718.75724,
    },
  ],
};
