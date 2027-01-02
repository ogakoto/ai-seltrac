/**
 * Append SPHD_E03–E11 + E05-TP VA (idempotent).
 * Sheet POB/POE are ~5 m beyond HA PC/PT — clip to HA tips.
 * Then cascade approach grades from host tip elev (keep PVI R+elev) when
 * |Δz| tip > 0.02 m, same method as PHD_W* cascade.
 * Run: npx tsx scripts/append_sphd_e_corridor_va.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import {
  applyVerticalElevationToNetwork,
  profilesFromVerticalCsv,
} from "../src/data/applyVerticalElevation.ts";
import { buildTrackNetwork } from "../src/network/trackNetwork.ts";
import { buildVerticalProfile } from "../src/geometry/verticalProfile.ts";
import { parseVerticalAlignmentCsv } from "../src/data/parseVerticalAlignmentCsv.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const vaPath = join(root, "src/data/tml_vertical_alignment.csv");
const haPath = join(root, "src/data/tml_alignment.csv");

let vaText = readFileSync(vaPath, "utf8");
if (/^,SPHD_E03,/m.test(vaText) && /^,SPHD_E11,/m.test(vaText)) {
  console.log("SPHD E-corridor VA already present — skip");
  process.exit(0);
}

/** Sheet rows (raw); POB/POE will be replaced by HA tips. */
const SHEET = {
  "SPHD_E05-TP": {
    flat: true,
    g: 0.643,
    pob: { ch: 2900.107, z: 14.293 },
    poe: { ch: 2912.107, z: 14.37 },
  },
  SPHD_E03: {
    pvi: 1331.959,
    R: -2780,
    z: 12.3,
    g1: -0.9,
    g2: 0,
    pvc: 1319.45,
    pvt: 1344.469,
    zpvc: 12.413,
    zpvt: 12.3,
    pob: { ch: 1227.854, z: 13.237 },
    poe: { ch: 2108.245, z: 12.3 },
  },
  SPHD_E04: {
    pvi: 1331.722,
    R: -2780,
    z: 12.3,
    g1: -0.9,
    g2: 0,
    pvc: 1319.212,
    pvt: 1344.231,
    zpvc: 12.413,
    zpvt: 12.3,
    pob: { ch: 1261.399, z: 12.933 },
    poe: { ch: 2074.7, z: 12.3 },
  },
  SPHD_E06: {
    pvi: 1330.239,
    R: -2000,
    z: 12.3,
    g1: -0.9,
    g2: 0,
    pvc: 1321.239,
    pvt: 1339.239,
    zpvc: 12.381,
    zpvt: 12.3,
    pob: { ch: 1285.63, z: 12.701 },
    poe: { ch: 2044.716, z: 12.3 },
  },
  SPHD_E07: {
    pvi: 1330.001,
    R: -2000,
    z: 12.3,
    g1: -0.9,
    g2: 0,
    pvc: 1321.001,
    pvt: 1339.001,
    zpvc: 12.381,
    zpvt: 12.3,
    pob: { ch: 1253.103, z: 12.992 },
    poe: { ch: 2011.171, z: 12.3 },
  },
  SPHD_E08: {
    pvi: 1329.309,
    R: -2000,
    z: 12.3,
    g1: -0.9,
    g2: 0,
    pvc: 1320.309,
    pvt: 1338.308,
    zpvc: 12.381,
    zpvt: 12.3,
    pob: { ch: 1284.724, z: 12.701 },
    poe: { ch: 2089.443, z: 12.3 },
  },
  SPHD_E09: {
    pvi: 1328.436,
    R: -2000,
    z: 12.3,
    g1: -0.9,
    g2: 0,
    pvc: 1319.437,
    pvt: 1337.436,
    zpvc: 12.381,
    zpvt: 12.3,
    pob: { ch: 1186.903, z: 13.574 },
    poe: { ch: 2052.175, z: 12.3 },
  },
  SPHD_E10: {
    pvi: 1327.193,
    R: -2780,
    z: 12.3,
    g1: -0.9,
    g2: 0,
    pvc: 1314.684,
    pvt: 1339.703,
    zpvc: 12.413,
    zpvt: 12.3,
    pob: { ch: 1259.516, z: 12.909 },
    poe: { ch: 2015.725, z: 12.3 },
  },
  SPHD_E11: {
    pvi: 1325.984,
    R: -2780,
    z: 12.3,
    g1: -0.9,
    g2: 0,
    pvc: 1313.475,
    pvt: 1338.494,
    zpvc: 12.413,
    zpvt: 12.3,
    pob: { ch: 1216.773, z: 13.283 },
    poe: { ch: 2145.69, z: 12.3 },
  },
};

const prepared = prepareTmlAlignments(readFileSync(haPath, "utf8"));
const haBy = new Map(prepared.alignments.map((a) => [a.name, a]));

function haSpan(name) {
  const ha = haBy.get(name);
  if (!ha?.points.length) throw new Error(`missing HA ${name}`);
  return {
    s0: ha.points[0].chainage,
    s1: ha.points[ha.points.length - 1].chainage,
  };
}

function r3(n) {
  return Number(n.toFixed(3));
}
function r4(n) {
  return Number(n.toFixed(4));
}

function rebuildSag(name, zPob, s0, s1, sheet) {
  const g1 = ((sheet.z - zPob) / (sheet.pvi - s0)) * 100;
  const L = (Math.abs(sheet.R) * Math.abs(sheet.g2 - g1)) / 100;
  const h = L / 2;
  const pvc = sheet.pvi - h;
  const pvt = sheet.pvi + h;
  const zpvc = sheet.z - (g1 / 100) * h;
  const zpvt = sheet.z + (sheet.g2 / 100) * h;
  return {
    g1,
    L,
    rows: [
      `,${name},POB,,${s0},,,,${r3(zPob)},${r4(g1)},,,`,
      `,${name},PVC,,${r4(pvc)},,,,${r3(zpvc)},${r4(g1)},,,`,
      `,${name},PVI,,${sheet.pvi},,,,${r3(sheet.z)},,,,${sheet.R}`,
      `,${name},PVT,,${r4(pvt)},,,,${r3(zpvt)},${sheet.g2},,,`,
      `,${name},POE,,${s1},,,,${r3(zpvt)},${sheet.g2},,,`,
    ],
    sheetPoints: [
      { type: "POB", chainage: s0, elevation: zPob, gradePercent: g1 },
      { type: "PVC", chainage: pvc, elevation: zpvc, gradePercent: g1 },
      { type: "PVI", chainage: sheet.pvi, elevation: sheet.z, radius: sheet.R },
      { type: "PVT", chainage: pvt, elevation: zpvt, gradePercent: sheet.g2 },
      { type: "POE", chainage: s1, elevation: zpvt, gradePercent: sheet.g2 },
    ],
  };
}

function sheetClippedRows(name, s0, s1, sheet) {
  // Extrapolate sheet POB elev to HA start along sheet g1
  const z0 = sheet.pob.z + (sheet.g1 / 100) * (s0 - sheet.pob.ch);
  return {
    z0,
    rows: [
      `,${name},POB,,${s0},,,,${r3(z0)},${sheet.g1},,,`,
      `,${name},PVC,,${sheet.pvc},,,,${sheet.zpvc},${sheet.g1},,,`,
      `,${name},PVI,,${sheet.pvi},,,,${sheet.z},,,,${sheet.R}`,
      `,${name},PVT,,${sheet.pvt},,,,${sheet.zpvt},${sheet.g2},,,`,
      `,${name},POE,,${s1},,,,${sheet.poe.z},${sheet.g2},,,`,
    ],
    sheetPoints: [
      { type: "POB", chainage: s0, elevation: z0, gradePercent: sheet.g1 },
      {
        type: "PVC",
        chainage: sheet.pvc,
        elevation: sheet.zpvc,
        gradePercent: sheet.g1,
      },
      {
        type: "PVI",
        chainage: sheet.pvi,
        elevation: sheet.z,
        radius: sheet.R,
      },
      {
        type: "PVT",
        chainage: sheet.pvt,
        elevation: sheet.zpvt,
        gradePercent: sheet.g2,
      },
      {
        type: "POE",
        chainage: s1,
        elevation: sheet.poe.z,
        gradePercent: sheet.g2,
      },
    ],
  };
}

// --- Build initial rows (clipped sheet) ---
const allRows = [];
const notes = [];

// E05-TP: constant grade, HA matches sheet tips
{
  const name = "SPHD_E05-TP";
  const { s0, s1 } = haSpan(name);
  const sh = SHEET[name];
  const z0 = sh.pob.z + (sh.g / 100) * (s0 - sh.pob.ch);
  const z1 = sh.poe.z + (sh.g / 100) * (s1 - sh.poe.ch);
  allRows.push(
    `,${name},POB,,${s0},,,,${r3(z0)},${sh.g},,,`,
    `,${name},POE,,${s1},,,,${r3(z1)},${sh.g},,,`,
  );
  notes.push(`${name}: flat ${sh.g}% clipped to HA ${s0}→${s1}`);
}

const sagOrderSeed = [
  "SPHD_E03",
  "SPHD_E04",
  "SPHD_E09",
  "SPHD_E11",
  "SPHD_E07",
  "SPHD_E08",
  "SPHD_E06",
  "SPHD_E10",
];

const seedProfiles = new Map();
for (const name of sagOrderSeed) {
  const { s0, s1 } = haSpan(name);
  const clipped = sheetClippedRows(name, s0, s1, SHEET[name]);
  seedProfiles.set(
    name,
    buildVerticalProfile({
      name,
      points: [],
      sheetPoints: clipped.sheetPoints,
    }),
  );
  // temporary — may replace after cascade
  for (const row of clipped.rows) allRows.push(row);
}

// Write temp VA for tip measurement against live E05
const tmpVa = vaText + (vaText.endsWith("\n") ? "" : "\n") + allRows.join("\n") + "\n";
writeFileSync(vaPath, tmpVa);

let net = buildTrackNetwork(prepared.alignments, 2);
net = applyVerticalElevationToNetwork(
  net,
  profilesFromVerticalCsv(tmpVa, {
    haAlignments: prepared.alignments,
    reversedNames: prepared.reversed,
  }),
  prepared.alignments,
);

function startHost(branch) {
  const t = net.tracks[branch];
  const sTip = t.sMin;
  for (const tr of net.transfers) {
    if (tr.fromTrack === branch && Math.abs(tr.fromS - sTip) < 1) {
      return { host: tr.toTrack, hostS: tr.toS, branchS: tr.fromS };
    }
    if (tr.toTrack === branch && Math.abs(tr.toS - sTip) < 1) {
      return { host: tr.fromTrack, hostS: tr.fromS, branchS: tr.toS };
    }
  }
  return null;
}

function elevHost(host, s, rebuilt) {
  if (rebuilt.has(host)) return rebuilt.get(host).elevAt(s);
  return net.tracks[host].poseAt(s).z;
}

const FAIL_M = 0.02;
const rebuilt = new Map();
// Cascade order: E03/E04 from E05; E09 from E05; E11 from E09 (start) — end on E05 flat;
// E07/E08 from E09; E06 from E07; E10 from E11
const cascadeOrder = [
  "SPHD_E03",
  "SPHD_E04",
  "SPHD_E09",
  "SPHD_E11",
  "SPHD_E07",
  "SPHD_E08",
  "SPHD_E06",
  "SPHD_E10",
];

const finalByName = new Map();
// Keep TP rows
finalByName.set(
  "SPHD_E05-TP",
  allRows.filter((r) => r.includes("SPHD_E05-TP")),
);

for (const name of cascadeOrder) {
  const { s0, s1 } = haSpan(name);
  const tip = startHost(name);
  const sheetProf = seedProfiles.get(name);
  const zSheet = sheetProf.elevAt(s0);
  let zHost = zSheet;
  if (tip) zHost = elevHost(tip.host, tip.hostS, rebuilt);
  const dz = zSheet - zHost;
  let use;
  if (Math.abs(dz) > FAIL_M && tip) {
    use = rebuildSag(name, zHost, s0, s1, SHEET[name]);
    notes.push(
      `${name}: cascade from ${tip.host}@${tip.hostS.toFixed(2)} Δz=${(dz * 1000).toFixed(1)}mm → g1=${use.g1.toFixed(4)}%`,
    );
  } else {
    use = sheetClippedRows(name, s0, s1, SHEET[name]);
    notes.push(
      `${name}: sheet grades (clip HA); tip Δz=${(dz * 1000).toFixed(1)}mm`,
    );
  }
  rebuilt.set(
    name,
    buildVerticalProfile({ name, points: [], sheetPoints: use.sheetPoints }),
  );
  finalByName.set(name, use.rows);
}

// Reassemble CSV: strip any prior E-corridor rows we just wrote, append finals
vaText = readFileSync(vaPath, "utf8");
for (const name of ["SPHD_E05-TP", ...cascadeOrder]) {
  const re = new RegExp(`^,${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")},.*$\\r?\\n?`, "gm");
  vaText = vaText.replace(re, "");
}
if (!vaText.endsWith("\n")) vaText += "\n";
const outRows = [];
for (const name of ["SPHD_E05-TP", ...cascadeOrder]) {
  outRows.push(...finalByName.get(name));
}
writeFileSync(vaPath, vaText + outRows.join("\n") + "\n");
for (const n of notes) console.log(n);
console.log("wrote", outRows.length, "E-corridor VA rows");
